import { assertValidAmount, assertValidCurrency } from '../utils/money';
import { normalizePhone } from '../utils/phone';
import {
  InvalidAmountError,
  InvalidRequestError,
  InvalidSignatureError,
  TransactionNotFoundError,
} from './errors';
import type {
  CollectInput,
  PaymentProvider,
  Transaction,
  WebhookEvent,
  WebhookRequest,
} from './types';

export interface PaymomoClientOptions {
  provider: PaymentProvider;
}

export interface PaymomoClient {
  /** Asks the customer to pay. Always returns a pending transaction. */
  collect(input: CollectInput): Promise<Transaction>;
  /** Reads the current status from the provider. */
  getStatus(id: string): Promise<Transaction>;
  /** Pass the raw body. The returned status is re-checked through the provider API. */
  parseWebhook(request: WebhookRequest): Promise<WebhookEvent>;
}

/** Validates inputs, then delegates to the provider. Stores nothing. */
export function createClient(options: PaymomoClientOptions): PaymomoClient {
  const provider = options?.provider;
  if (!provider) throw new InvalidRequestError('createClient: a provider is required');

  return {
    async collect(input) {
      if (!isObject(input)) throw new InvalidRequestError('collect() needs a payment object');
      const { amount, currency, reference } = input;
      assertValidAmount(amount);
      assertValidCurrency(currency);
      if (!provider.capabilities.currencies.includes(currency)) {
        throw new InvalidAmountError(`${provider.name} does not support ${currency}`);
      }
      // A lone surrogate (an emoji cut in half) cannot be put in a URL.
      if (
        typeof reference !== 'string' ||
        reference.trim() === '' ||
        /\p{Surrogate}/u.test(reference)
      ) {
        throw new InvalidRequestError('A unique reference is required');
      }
      if (
        input.operator !== undefined &&
        input.operator !== 'mtn' &&
        input.operator !== 'moov' &&
        input.operator !== 'celtiis'
      ) {
        throw new InvalidRequestError("operator must be 'mtn', 'moov' or 'celtiis'");
      }
      const phone = normalizePhone(input.phone);

      const transaction = await provider.collect({ ...input, phone });

      // Rule 2: the customer has not approved yet, whatever the provider answered.
      const { failureReason, providerTransactionId, ...rest } = transaction;
      return { ...rest, status: 'pending' };
    },

    async getStatus(id) {
      if (typeof id !== 'string' || id.trim() === '') {
        throw new TransactionNotFoundError('A transaction id is required');
      }
      return provider.getStatus(id);
    },

    async parseWebhook(request) {
      if (!isObject(request) || !isObject(request.headers)) {
        throw new InvalidRequestError('parseWebhook() needs the body and the headers');
      }
      // Rule 11: a body already parsed as JSON cannot be verified.
      if (typeof request.body !== 'string' && !(request.body instanceof Uint8Array)) {
        throw new InvalidSignatureError('Pass the raw request body, not parsed JSON');
      }
      return provider.parseWebhook(request);
    },
  };
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}
