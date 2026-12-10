import { describe, expect, it } from 'vitest';
import {
  AuthenticationError,
  InvalidAmountError,
  InvalidPhoneError,
  InvalidRequestError,
  InvalidSignatureError,
  PaymomoError,
  ProviderUnavailableError,
  TransactionNotFoundError,
} from '../../src';

describe('errors', () => {
  it.each([
    [InvalidAmountError, 'InvalidAmountError', 'invalid_amount'],
    [InvalidPhoneError, 'InvalidPhoneError', 'invalid_phone'],
    [InvalidRequestError, 'InvalidRequestError', 'invalid_request'],
    [AuthenticationError, 'AuthenticationError', 'authentication_failed'],
    [InvalidSignatureError, 'InvalidSignatureError', 'invalid_signature'],
    [ProviderUnavailableError, 'ProviderUnavailableError', 'provider_unavailable'],
    [TransactionNotFoundError, 'TransactionNotFoundError', 'transaction_not_found'],
  ])('%o has a stable name and code', (ErrorClass, name, code) => {
    const error = new ErrorClass();

    expect(error).toBeInstanceOf(PaymomoError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe(name);
    expect(error.code).toBe(code);
    expect(error.message).not.toBe('');
  });

  it('keeps a custom message and the original cause', () => {
    const cause = new TypeError('fetch failed');
    const error = new ProviderUnavailableError('Request timed out', { cause });

    expect(error.message).toBe('Request timed out');
    expect(error.cause).toBe(cause);
  });
});
