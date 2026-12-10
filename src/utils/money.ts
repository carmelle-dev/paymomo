import { InvalidAmountError } from '../core/errors';
import type { Currency } from '../core/types';

const CURRENCIES: Record<Currency, true> = { XOF: true, XAF: true, EUR: true };

export function assertValidAmount(amount: unknown): asserts amount is number {
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
    throw new InvalidAmountError();
  }
}

export function assertValidCurrency(currency: unknown): asserts currency is Currency {
  if (typeof currency !== 'string' || !Object.hasOwn(CURRENCIES, currency)) {
    throw new InvalidAmountError('Currency must be XOF, XAF or EUR');
  }
}
