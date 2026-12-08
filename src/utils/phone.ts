import { InvalidPhoneError } from '../core/errors';

// WAEMU (UEMOA) dialing codes. Each one has three digits.
const COUNTRIES: Record<string, string> = {
  '221': 'SN',
  '223': 'ML',
  '225': 'CI',
  '226': 'BF',
  '227': 'NE',
  '228': 'TG',
  '229': 'BJ',
  '245': 'GW',
};

/** Benin national numbers have 10 digits and start with 01. */
const BENIN_LOCAL = /^01\d{8}$/;

/**
 * Rule 7: returns the number in E.164, e.g. +2290197000000.
 *
 * Accepts international numbers (+… or 00…) and Benin numbers written without the `+`.
 * Spaces, dots, dashes and parentheses are ignored.
 * The number is never put in the error message (rule 8).
 */
export function normalizePhone(phone: unknown): string {
  if (typeof phone !== 'string') throw new InvalidPhoneError();

  let digits = phone.replace(/[\s.()-]/g, '').replace(/^00/, '+');

  if (BENIN_LOCAL.test(digits)) digits = `+229${digits}`;
  else if (digits.startsWith('229') && BENIN_LOCAL.test(digits.slice(3))) digits = `+${digits}`;

  if (!/^\+[1-9]\d{7,14}$/.test(digits)) {
    throw new InvalidPhoneError('Use the international format, e.g. +229 01 XX XX XX XX');
  }
  if (digits.startsWith('+229') && !BENIN_LOCAL.test(digits.slice(4))) {
    throw new InvalidPhoneError('Benin numbers have 10 digits starting with 01 after +229');
  }

  return digits;
}

/** ISO 3166-1 code of a WAEMU number in E.164, or undefined for any other country. */
export function getCountry(e164: string): string | undefined {
  return COUNTRIES[e164.slice(1, 4)];
}
