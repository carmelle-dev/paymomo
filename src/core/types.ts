export type ProviderName = 'mtn' | 'fedapay';

export type Environment = 'sandbox' | 'production';

export type Currency = 'XOF' | 'XAF' | 'EUR';

/** Mobile Money operator of the payer. Used by providers that need it (FedaPay). */
export type Operator = 'mtn' | 'moov' | 'celtiis';

export type Status = 'pending' | 'successful' | 'failed' | 'cancelled' | 'expired';

export type FailureReason =
  | 'insufficient_funds'
  | 'payer_rejected'
  | 'limit_reached'
  | 'invalid_phone'
  | 'timeout'
  | 'provider_error'
  | 'unknown';

export interface Transaction {
  /** ID of the transaction at the provider. */
  id: string;
  /** Unique reference chosen by the merchant. */
  reference: string;
  provider: ProviderName;
  status: Status;
  /** Positive integer, e.g. 5000. */
  amount: number;
  currency: Currency;
  /** E.164, e.g. +2290197000000. */
  phone: string;
  /** Only set when the status is failed, cancelled or expired. */
  failureReason?: FailureReason;
  /** Absent while the transaction is pending. */
  providerTransactionId?: string;
  /** ISO 8601. Absent when the provider does not return it (MTN status checks). */
  createdAt?: string;
  /** Raw provider response. */
  raw: unknown;
}

export interface CollectInput {
  /** Positive integer, e.g. 5000. */
  amount: number;
  currency: Currency;
  phone: string;
  /** Unique per payment: it prevents charging the customer twice. */
  reference: string;
  description?: string;
  callbackUrl?: string;
  /** Defaults to 'mtn'. Ignored by providers that do not need it. */
  operator?: Operator;
}

export interface WebhookRequest {
  /** Raw request body, not parsed JSON: signatures are computed on these exact bytes. */
  body: string | Uint8Array;
  /** Node.js headers (Express, Fastify) or web `Headers` (Next.js). */
  headers: Headers | Record<string, string | string[] | undefined>;
}

export interface WebhookEvent {
  type: 'transaction.updated';
  provider: ProviderName;
  /** False when the provider does not sign its webhooks (MTN). */
  signatureVerified: boolean;
  /** Status re-checked through the provider API. */
  transaction: Transaction;
  /** Original payload. */
  raw: unknown;
}

export interface Capabilities {
  /** ISO 3166-1 alpha-2 codes, e.g. BJ. */
  countries: readonly string[];
  currencies: readonly Currency[];
  payout: boolean;
  refund: boolean;
}

export interface PaymentProvider {
  readonly name: ProviderName;
  readonly capabilities: Capabilities;
  collect(input: CollectInput): Promise<Transaction>;
  getStatus(id: string): Promise<Transaction>;
  parseWebhook(request: WebhookRequest): Promise<WebhookEvent>;
}
