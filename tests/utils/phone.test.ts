import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { InvalidPhoneError } from '../../src';
import { getCountry, normalizePhone } from '../../src/utils/phone';

// Rule 7: E.164, with the 10-digit Benin format accepted and converted.
describe('normalizePhone', () => {
  it.each([
    ['0197000000', '+2290197000000'],
    ['01 97 00 00 00', '+2290197000000'],
    ['01-97.00.00.00', '+2290197000000'],
    ['2290197000000', '+2290197000000'],
    ['002290197000000', '+2290197000000'],
    ['+229 01 97 00 00 00', '+2290197000000'],
    ['+221 (77) 123-45-67', '+221771234567'],
    // MTN sandbox test numbers are not African.
    ['+46733123450', '+46733123450'],
  ])('converts %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each([
    ['an empty string', ''],
    ['letters', '+22901970000AB'],
    ['a local number without a country', '771234567'],
    ['the old 8-digit Benin format', '97000000'],
    ['the old 8-digit Benin format with +229', '+22997000000'],
    ['a Benin number that is too long', '+22901970000000'],
    ['a number that is too short', '+2211234'],
    ['a number that is too long', '+1234567890123456'],
    ['a country code starting with 0', '+0197000000'],
    ['a + in the middle', '229+0197000000'],
    ['a number type', 2290197000000],
    ['undefined', undefined],
  ])('rejects %s', (_label, input) => {
    expect(() => normalizePhone(input)).toThrow(InvalidPhoneError);
  });

  // Rule 8: no full phone number in errors.
  it('never puts the number in the error', () => {
    let error: unknown;
    try {
      normalizePhone('+22997000000');
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(InvalidPhoneError);
    expect(inspect(error)).not.toContain('97000000');
  });
});

describe('getCountry', () => {
  it.each([
    ['+2290197000000', 'BJ'],
    ['+221771234567', 'SN'],
    ['+2250700000000', 'CI'],
    ['+46733123450', undefined],
  ])('finds the country of %s', (phone, country) => {
    expect(getCountry(phone)).toBe(country);
  });
});
