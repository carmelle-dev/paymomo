import { describe, expect, it } from 'vitest';
import { InvalidAmountError } from '../../src';
import { assertValidAmount, assertValidCurrency } from '../../src/utils/money';

// Rule 1: integer amounts, no silent rounding.
describe('assertValidAmount', () => {
  it.each([1, 5000, Number.MAX_SAFE_INTEGER])('accepts %s', (amount) => {
    expect(() => assertValidAmount(amount)).not.toThrow();
  });

  it.each([
    ['zero', 0],
    ['a negative amount', -5000],
    ['a decimal', 5000.5],
    ['a tiny decimal', 0.1],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['an unsafe integer', Number.MAX_SAFE_INTEGER + 1],
    ['a numeric string', '5000'],
    ['a bigint', 5000n],
    ['null', null],
    ['undefined', undefined],
  ])('rejects %s', (_label, amount) => {
    expect(() => assertValidAmount(amount)).toThrow(InvalidAmountError);
  });
});

describe('assertValidCurrency', () => {
  it.each(['XOF', 'XAF', 'EUR'])('accepts %s', (currency) => {
    expect(() => assertValidCurrency(currency)).not.toThrow();
  });

  it.each(['USD', 'xof', '', 'toString', undefined])('rejects %s', (currency) => {
    expect(() => assertValidCurrency(currency)).toThrow(InvalidAmountError);
  });
});
