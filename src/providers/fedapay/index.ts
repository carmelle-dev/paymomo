import {
  InvalidRequestError,
  ProviderUnavailableError,
  TransactionNotFoundError,
} from '../../core/errors';
import { httpRequest } from '../../core/http';
import type {
  CollectInput,
  Environment,
  Operator,
  PaymentProvider,
  Transaction,
} from '../../core/types';
import { getCountry } from '../../utils/phone';
import { mapStatus } from './mapping';

export interface FedapayConfig {
  /** Secret API key: `sk_sandbox_…` or `sk_live_…`. */
  secretKey: string;
  /** Secret of your webhook endpoint (used by `parseWebhook()`). */
  webhookSecret?: string;
  env: Environment;
  /** Overrides the FedaPay host. */
  baseUrl?: string;
  /** Per request. Defaults to 30 seconds. */
  timeoutMs?: number;
}

const BASE_URLS: Record<Environment, string> = {
  sandbox: 'https://sandbox-api.fedapay.com/v1',
  production: 'https://api.fedapay.com/v1',
};

/** FedaPay payment `mode` for each country and operator, without redirection. */
const MODES: Record<string, Partial<Record<Operator, string>>> = {
  BJ: { mtn: 'mtn_open', moov: 'moov' },
  CI: { mtn: 'mtn_ci' },
  TG: { moov: 'moov_tg' },
};

type Json = Record<string, unknown>;

/**
 * FedaPay adapter (mobile money, without redirection).
 *
 * Pass `operator` to `collect()`: it defaults to `'mtn'`.
 */
export function fedapay(config: FedapayConfig): PaymentProvider {
  if (!Object.hasOwn(BASE_URLS, config.env)) {
    throw new InvalidRequestError("env must be 'sandbox' or 'production'");
  }
  if (!config.secretKey) throw new InvalidRequestError('fedapay: secretKey is required');
  const baseUrl = config.baseUrl ?? BASE_URLS[config.env];

  async function call(method: 'GET' | 'POST', path: string, json?: unknown) {
    return httpRequest({
      method,
      url: `${baseUrl}/${path}`,
      headers: { Authorization: `Bearer ${config.secretKey}` },
      ...(json === undefined ? {} : { json }),
      ...(config.timeoutMs === undefined ? {} : { timeoutMs: config.timeoutMs }),
    });
  }

  async function getStatus(id: string): Promise<Transaction> {
    // FedaPay ids are integers. Also keeps outside ids from altering the URL.
    if (!/^\d+$/.test(id)) throw new TransactionNotFoundError();

    const { status, body } = await call('GET', `transactions/${id}`);
    if (status === 404) throw new TransactionNotFoundError();
    if (status !== 200) {
      throw new ProviderUnavailableError(`FedaPay status check failed (HTTP ${status})`);
    }
    return toTransaction(unwrap(body));
  }

  /** The transaction already created for this merchant reference, if any. */
  async function findByReference(reference: string): Promise<Json | undefined> {
    const { status, body } = await call(
      'GET',
      `transactions/merchant/${encodeURIComponent(reference)}`,
    );
    return status === 200 ? unwrap(body) : undefined;
  }

  return {
    name: 'fedapay',
    capabilities: {
      countries: Object.keys(MODES),
      currencies: ['XOF'],
      payout: false,
      refund: false,
    },

    async collect(input) {
      const country = getCountry(input.phone);
      const mode = country ? MODES[country]?.[input.operator ?? 'mtn'] : undefined;
      if (!country || !mode) {
        throw new InvalidRequestError(
          `fedapay: no ${input.operator ?? 'mtn'} payment for this phone number's country`,
        );
      }
      const phoneNumber = { number: input.phone, country: country.toLowerCase() };

      const created = await createTransaction(input, phoneNumber);
      const { id } = created;

      if (created.status === 'pending') {
        const tokenResponse = await call('POST', `transactions/${id}/token`);
        const { token } = (tokenResponse.body ?? {}) as Json;
        if (tokenResponse.status >= 300 || typeof token !== 'string') {
          throw new InvalidRequestError(
            `FedaPay refused the payment token (HTTP ${tokenResponse.status})`,
          );
        }

        // The sandbox refuses the operator modes: it only has a test mode.
        const sent = await call('POST', config.env === 'sandbox' ? 'momo_test' : mode, {
          token,
          phone_number: phoneNumber,
        });
        if (sent.status >= 300) {
          throw new InvalidRequestError(
            `FedaPay refused to start the payment (HTTP ${sent.status})`,
          );
        }
      }

      return {
        id: String(id),
        reference: input.reference,
        provider: 'fedapay',
        status: 'pending',
        amount: input.amount,
        currency: 'XOF',
        phone: input.phone,
        ...(typeof created.raw.created_at === 'string'
          ? { createdAt: created.raw.created_at }
          : {}),
        raw: created.raw,
      };
    },

    getStatus,

    async parseWebhook() {
      throw new InvalidRequestError('fedapay: webhooks are not supported yet');
    },
  };

  /**
   * Rule 5: FedaPay needs a unique merchant_reference. If it exists already (a retry), the
   * existing transaction is used again, after checking it is the same payment.
   */
  async function createTransaction(
    input: CollectInput,
    phoneNumber: { number: string; country: string },
  ): Promise<{ id: number | string; status: unknown; raw: Json }> {
    const { status, body } = await call('POST', 'transactions', {
      description: input.description ?? input.reference,
      amount: input.amount,
      currency: { iso: 'XOF' },
      merchant_reference: input.reference,
      ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}),
      customer: { phone_number: phoneNumber },
      // FedaPay does not return the phone number of a transaction: keep it for getStatus().
      custom_metadata: { phone: input.phone },
    });

    let raw: Json | undefined;
    if (status === 200 || status === 201) {
      raw = unwrap(body);
    } else {
      const existing = await findByReference(input.reference);
      if (existing) {
        const metadata = (existing.custom_metadata ?? {}) as Json;
        if (existing.amount !== input.amount || metadata.phone !== input.phone) {
          throw new InvalidRequestError('This reference was already used for another payment');
        }
        raw = existing;
      }
    }

    const id = raw?.id;
    if (!raw || (typeof id !== 'number' && typeof id !== 'string')) {
      throw new InvalidRequestError(`FedaPay refused to create the transaction (HTTP ${status})`);
    }
    return { id, status: raw.status ?? 'pending', raw };
  }
}

/** FedaPay wraps some responses, e.g. `{ "v1/transaction": { … } }`. */
function unwrap(body: unknown): Json {
  const data = (body ?? {}) as Json;
  const wrapped = data['v1/transaction'];
  return typeof wrapped === 'object' && wrapped !== null ? (wrapped as Json) : data;
}

function toTransaction(data: Json): Transaction {
  const mapped = mapStatus(data.status);
  const amount = data.amount;
  const metadata = (data.custom_metadata ?? {}) as Json;

  if (!mapped || typeof amount !== 'number' || !Number.isSafeInteger(amount)) {
    throw new ProviderUnavailableError('FedaPay returned an unexpected transaction');
  }
  // Without these, the transaction was not created with paymomo.
  if (
    typeof data.merchant_reference !== 'string' ||
    typeof metadata.phone !== 'string' ||
    (typeof data.id !== 'number' && typeof data.id !== 'string')
  ) {
    throw new TransactionNotFoundError('This transaction was not created with paymomo');
  }

  return {
    id: String(data.id),
    reference: data.merchant_reference,
    provider: 'fedapay',
    ...mapped,
    amount,
    currency: 'XOF',
    phone: metadata.phone,
    ...(mapped.status !== 'pending' && typeof data.transaction_key === 'string'
      ? { providerTransactionId: data.transaction_key }
      : {}),
    ...(typeof data.created_at === 'string' ? { createdAt: data.created_at } : {}),
    raw: data,
  };
}
