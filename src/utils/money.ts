import { InvalidAmountError } from '../core/errors';
import type { Currency } from '../core/types';

// A Record keeps this list in step with the Currency type: a missing code does not compile.
const CURRENCIES: Record<Currency, true> = { XOF: true, XAF: true, EUR: true };

/**
 * Rule 1: amounts are positive integers. Never rounds: an invalid amount throws.
 * Accepts `unknown` because JavaScript callers have no type check.
 */
export function assertValidAmount(amount: unknown): asserts amount is number {
  // Safe integers only: beyond this limit, numbers silently lose precision.
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
    throw new InvalidAmountError();
  }
}

export function assertValidCurrency(currency: unknown): asserts currency is Currency {
  if (typeof currency !== 'string' || !Object.hasOwn(CURRENCIES, currency)) {
    throw new InvalidAmountError('Currency must be XOF, XAF or EUR');
  }
}
