export type ErrorCode =
  | 'invalid_amount'
  | 'invalid_phone'
  | 'invalid_request'
  | 'authentication_failed'
  | 'invalid_signature'
  | 'provider_unavailable'
  | 'transaction_not_found';

/**
 * Base class of every paymomo error.
 * Messages must never contain keys, tokens or full phone numbers.
 */
export abstract class PaymomoError extends Error {
  /** Stable identifier, safe to use in application logic. */
  abstract readonly code: ErrorCode;
}

export class InvalidAmountError extends PaymomoError {
  override readonly name = 'InvalidAmountError';
  readonly code = 'invalid_amount';

  constructor(message = 'Amount must be a positive integer', options?: ErrorOptions) {
    super(message, options);
  }
}

export class InvalidPhoneError extends PaymomoError {
  override readonly name = 'InvalidPhoneError';
  readonly code = 'invalid_phone';

  constructor(message = 'Invalid phone number', options?: ErrorOptions) {
    super(message, options);
  }
}

/** A request that is incomplete, or that the provider refuses (e.g. a reference already used). */
export class InvalidRequestError extends PaymomoError {
  override readonly name = 'InvalidRequestError';
  readonly code = 'invalid_request';

  constructor(message = 'Invalid request', options?: ErrorOptions) {
    super(message, options);
  }
}

export class AuthenticationError extends PaymomoError {
  override readonly name = 'AuthenticationError';
  readonly code = 'authentication_failed';

  constructor(message = 'The provider rejected the credentials', options?: ErrorOptions) {
    super(message, options);
  }
}

export class InvalidSignatureError extends PaymomoError {
  override readonly name = 'InvalidSignatureError';
  readonly code = 'invalid_signature';

  constructor(message = 'Invalid webhook signature', options?: ErrorOptions) {
    super(message, options);
  }
}

export class ProviderUnavailableError extends PaymomoError {
  override readonly name = 'ProviderUnavailableError';
  readonly code = 'provider_unavailable';

  constructor(message = 'The provider is unavailable', options?: ErrorOptions) {
    super(message, options);
  }
}

export class TransactionNotFoundError extends PaymomoError {
  override readonly name = 'TransactionNotFoundError';
  readonly code = 'transaction_not_found';

  constructor(message = 'Transaction not found', options?: ErrorOptions) {
    super(message, options);
  }
}
