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
import { verifySignature } from './signature';

export interface FedapayConfig {
  /** Secret API key: `sk_sandbox_…` or `sk_live_…`. */
  secretKey: string;
  /** Secret of your webhook endpoint (`wh_…`), required by `parseWebhook()`. */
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
  BJ: { mtn: 'mtn_open', moov: 'moov', celtiis: 'sbin' },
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
  if (!Object.hasOwn(BASE_URLS, config?.env)) {
    throw new InvalidRequestError("env must be 'sandbox' or 'production'");
  }
  if (!config.secretKey) throw new InvalidRequestError('fedapay: secretKey is required');
  const baseUrl = config.baseUrl || BASE_URLS[config.env];
  const inFlight = new Map<string, Promise<Transaction>>();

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

  async function startPayment(input: CollectInput): Promise<Transaction> {
    const country = getCountry(input.phone);
    const mode =
      config.env === 'sandbox'
        ? 'momo_test'
        : country
          ? MODES[country]?.[input.operator ?? 'mtn']
          : undefined;
    if (!country || !mode) {
      throw new InvalidRequestError(
        `fedapay: no ${input.operator ?? 'mtn'} payment for this phone number's country`,
      );
    }
    const phoneNumber = { number: input.phone, country: country.toLowerCase() };

    const created = await createTransaction(input, phoneNumber);
    const { id } = created;

    // FedaPay sets `mode` once a payment request has been accepted. Sending a second one for
    // the same transaction could charge the customer twice.
    if (created.status === 'pending' && created.raw.mode == null) {
      const tokenResponse = await call('POST', `transactions/${id}/token`);
      const { token } = (tokenResponse.body ?? {}) as Json;
      if (tokenResponse.status >= 300) {
        throw new InvalidRequestError(
          `FedaPay refused the payment token (HTTP ${tokenResponse.status})`,
        );
      }
      if (typeof token !== 'string') {
        throw new ProviderUnavailableError('FedaPay returned no payment token');
      }

      // The sandbox refuses the operator modes: it only has a test mode.
      const sent = await call('POST', mode, {
        token,
        phone_number: phoneNumber,
      });
      if (sent.status >= 300) {
        throw new InvalidRequestError(`FedaPay refused to start the payment (HTTP ${sent.status})`);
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
      ...(typeof created.raw.created_at === 'string' ? { createdAt: created.raw.created_at } : {}),
      raw: created.raw,
    };
  }

  return {
    name: 'fedapay',
    capabilities: {
      countries: Object.keys(MODES),
      currencies: ['XOF'],
      payout: false,
      refund: false,
    },

    collect(input) {
      // Simultaneous identical calls (double click) share one payment request.
      const key = JSON.stringify([input.reference, input.amount, input.phone, input.operator]);
      let pending = inFlight.get(key);
      if (!pending) {
        pending = startPayment(input).finally(() => inFlight.delete(key));
        inFlight.set(key, pending);
      }
      return pending;
    },

    getStatus,

    async parseWebhook(request) {
      if (!config.webhookSecret) {
        throw new InvalidRequestError('fedapay: webhookSecret is required to read webhooks');
      }
      // The signature is checked before anything in the body is read.
      verifySignature(request, config.webhookSecret);

      const payload = parsePayload(request.body);
      // Rule 3: even signed, a webhook is not proof of payment: read the status from the API.
      const transaction = await getStatus(transactionId(payload));

      return {
        type: 'transaction.updated',
        provider: 'fedapay',
        signatureVerified: true,
        transaction,
        raw: payload,
      };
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

    const created = status === 200 || status === 201;
    const raw = created ? unwrap(body) : await findByReference(input.reference);
    const id = raw?.id;

    if (!raw || (typeof id !== 'number' && typeof id !== 'string')) {
      // After a success status the transaction probably exists: this is not a refusal.
      if (created || raw) {
        throw new ProviderUnavailableError('FedaPay returned an unreadable transaction');
      }
      throw new InvalidRequestError(`FedaPay refused to create the transaction (HTTP ${status})`);
    }
    if (!created) {
      const metadata = (raw.custom_metadata ?? {}) as Json;
      if (raw.amount !== input.amount || metadata.phone !== input.phone) {
        throw new InvalidRequestError('This reference was already used for another payment');
      }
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

function parsePayload(body: string | Uint8Array): Json {
  try {
    const text = typeof body === 'string' ? body : new TextDecoder().decode(body);
    const payload: unknown = JSON.parse(text);
    if (typeof payload === 'object' && payload !== null && !Array.isArray(payload)) {
      return payload as Json;
    }
  } catch {
    // Reported below, without quoting the body: it holds customer data.
  }
  throw new InvalidRequestError('FedaPay webhook body is not a JSON object');
}

/** Not documented by FedaPay. Sandbox deliveries are `{ name, object, entity, account }`. */
function transactionId(payload: Json): string {
  const name = payload.name ?? payload.type;
  if (typeof name === 'string' && !name.startsWith('transaction.')) {
    throw new InvalidRequestError('Only FedaPay transaction events are supported');
  }
  const id = (payload.entity as Json | undefined)?.id ?? payload.object_id;
  if (typeof id !== 'number' && typeof id !== 'string') {
    throw new InvalidRequestError('FedaPay webhook without a transaction id');
  }
  return String(id);
}

function toTransaction(data: Json): Transaction {
  const mapped = mapStatus(data.status);
  const amount = data.amount;
  const metadata = (data.custom_metadata ?? {}) as Json;

  if (!mapped || typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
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
