import { createHash } from 'node:crypto';
import {
  AuthenticationError,
  InvalidRequestError,
  ProviderUnavailableError,
  TransactionNotFoundError,
} from '../../core/errors';
import { httpRequest } from '../../core/http';
import { parsePayload } from '../../core/payload';
import type { Currency, Environment, PaymentProvider, Transaction } from '../../core/types';
import { createTokenSource, resolveBaseUrl } from './auth';
import { mapStatus } from './mapping';

export { createSandboxCredentials, type SandboxCredentialsInput } from './auth';

export interface MtnConfig {
  /** Primary key of your Collection subscription. */
  subscriptionKey: string;
  apiUser: string;
  apiKey: string;
  env: Environment;
  /** Required in production: the value MTN gives you for your country. */
  targetEnvironment?: string;
  /**
   * Stable value used to derive transaction ids from your references. Defaults to `apiUser`.
   * Set it before you ever change `apiUser`: with another value, an old reference can be
   * charged again and its callbacks are no longer recognised.
   */
  referenceNamespace?: string;
  /** Overrides the MTN host. */
  baseUrl?: string;
  /** Per request. Defaults to 30 seconds. */
  timeoutMs?: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The MTN sandbox only accepts EUR, so XOF and XAF are sent as EUR there. */
export function mtn(config: MtnConfig): PaymentProvider {
  const baseUrl = resolveBaseUrl(config?.env, config?.baseUrl);
  const sandbox = config.env === 'sandbox';

  for (const key of ['subscriptionKey', 'apiUser', 'apiKey'] as const) {
    if (!config[key]) throw new InvalidRequestError(`mtn: ${key} is required`);
  }
  const targetEnvironment = sandbox ? 'sandbox' : config.targetEnvironment;
  if (!targetEnvironment) {
    throw new InvalidRequestError('mtn: targetEnvironment is required in production');
  }

  const namespace = config.referenceNamespace || config.apiUser;
  const getToken = createTokenSource({ ...config, baseUrl });

  async function call(
    method: 'GET' | 'POST',
    path: string,
    options: { headers?: Record<string, string>; json?: unknown } = {},
  ) {
    const request = {
      method,
      url: `${baseUrl}/collection/v1_0/${path}`,
      headers: {
        Authorization: `Bearer ${await getToken()}`,
        'Ocp-Apim-Subscription-Key': config.subscriptionKey,
        'X-Target-Environment': targetEnvironment as string,
        ...options.headers,
      },
      ...(options.json === undefined ? {} : { json: options.json }),
      ...(config.timeoutMs === undefined ? {} : { timeoutMs: config.timeoutMs }),
    };
    try {
      return await httpRequest(request);
    } catch (error) {
      // Token revoked: get a new one next time.
      if (error instanceof AuthenticationError) getToken.clear();
      throw error;
    }
  }

  async function getStatus(id: string): Promise<Transaction> {
    if (!UUID.test(id)) throw new TransactionNotFoundError();

    const { status, body } = await call('GET', `requesttopay/${id}`);
    if (status === 404) throw new TransactionNotFoundError();
    if (status !== 200) {
      throw new ProviderUnavailableError(`MTN status check failed (HTTP ${status})`);
    }
    return toTransaction(id, body);
  }

  return {
    name: 'mtn',
    capabilities: {
      countries: ['BJ', 'CI', 'CM', 'CG'],
      currencies: sandbox ? ['XOF', 'XAF', 'EUR'] : ['XOF', 'XAF'],
      payout: false,
      refund: false,
    },

    async collect(input) {
      const id = toReferenceId(namespace, input.reference);
      const currency: Currency = sandbox ? 'EUR' : input.currency;
      const payment = {
        amount: String(input.amount),
        currency,
        externalId: input.reference,
        payer: { partyIdType: 'MSISDN', partyId: input.phone.replace('+', '') },
        payerMessage: input.description ?? '',
        payeeNote: input.description ?? '',
      };

      const { status } = await call('POST', 'requesttopay', {
        headers: {
          'X-Reference-Id': id,
          ...(input.callbackUrl ? { 'X-Callback-Url': input.callbackUrl } : {}),
        },
        json: payment,
      });

      if (status === 409) {
        const existing = await getStatus(id);
        if (
          existing.amount !== input.amount ||
          existing.currency !== currency ||
          existing.phone !== input.phone
        ) {
          throw new InvalidRequestError('This reference was already used for another payment');
        }
        return existing;
      }
      if (status !== 202) {
        throw new InvalidRequestError(`MTN refused the payment request (HTTP ${status})`);
      }

      return {
        id,
        reference: input.reference,
        provider: 'mtn',
        status: 'pending',
        amount: input.amount,
        currency,
        phone: input.phone,
        createdAt: new Date().toISOString(),
        raw: undefined,
      };
    },

    getStatus,

    async parseWebhook(request) {
      const payload = parsePayload(request.body, 'MTN callback');
      const { externalId } = payload;
      if (typeof externalId !== 'string' || externalId === '') {
        throw new InvalidRequestError('MTN callback without externalId');
      }

      // Callbacks only carry our reference, and are unsigned: ask MTN for the real status.
      const transaction = await getStatus(toReferenceId(namespace, externalId));

      return {
        type: 'transaction.updated',
        provider: 'mtn',
        signatureVerified: false,
        transaction,
        raw: payload,
      };
    },
  };
}

// Same reference, same X-Reference-Id: MTN refuses the second one. Must be a UUID v4.
function toReferenceId(namespace: string, reference: string): string {
  const hex = createHash('sha256').update(`${namespace}\n${reference}`).digest('hex');
  const variant = ((Number.parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function toTransaction(id: string, body: unknown): Transaction {
  const data = (body ?? {}) as Record<string, unknown>;
  const mapped = mapStatus(data.status, data.reason);
  const partyId = (data.payer as { partyId?: unknown } | undefined)?.partyId;
  // A string. Number() alone would turn null or '' into 0.
  const amount = /^\d+(\.0+)?$/.test(String(data.amount)) ? Number(data.amount) : 0;

  if (
    !mapped ||
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    typeof data.currency !== 'string' ||
    typeof data.externalId !== 'string' ||
    typeof partyId !== 'string'
  ) {
    throw new ProviderUnavailableError('MTN returned an unexpected transaction');
  }

  const { financialTransactionId } = data;
  return {
    id,
    reference: data.externalId,
    provider: 'mtn',
    ...mapped,
    amount,
    currency: data.currency as Currency,
    phone: `+${partyId}`,
    ...(mapped.status !== 'pending' && typeof financialTransactionId === 'string'
      ? { providerTransactionId: financialTransactionId }
      : {}),
    raw: body,
  };
}
