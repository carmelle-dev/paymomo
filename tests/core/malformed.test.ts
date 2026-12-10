import { describe, expect, it } from 'vitest';
import { createClient, InvalidRequestError } from '../../src';
import { fedapay } from '../../src/providers/fedapay';
import { mtn } from '../../src/providers/mtn';

// JavaScript callers get paymomo errors, never a bare TypeError.
const provider = fedapay({ secretKey: 'sk_sandbox_x', env: 'sandbox' });
const client = createClient({ provider });
const input = { amount: 100, currency: 'XOF', phone: '0197000000', reference: 'A' } as const;

describe('malformed calls', () => {
  it.each([
    ['createClient()', () => createClient(undefined as never)],
    ['createClient({})', () => createClient({} as never)],
    ['mtn()', () => mtn(undefined as never)],
    ['fedapay()', () => fedapay(undefined as never)],
  ])('%s throws InvalidRequestError', (_label, call) => {
    expect(call).toThrow(InvalidRequestError);
  });

  it.each([
    ['collect()', () => client.collect(undefined as never)],
    ['collect(null)', () => client.collect(null as never)],
    ['a half emoji in the reference', () => client.collect({ ...input, reference: 'A\ud83d' })],
    ['parseWebhook()', () => client.parseWebhook(undefined as never)],
    ['parseWebhook without headers', () => client.parseWebhook({ body: '{}' } as never)],
    [
      'an invalid baseUrl',
      () =>
        createClient({
          provider: fedapay({ secretKey: 'k', env: 'sandbox', baseUrl: 'nope' }),
        }).collect(input),
    ],
  ])('%s rejects with InvalidRequestError', async (_label, call) => {
    await expect(call()).rejects.toBeInstanceOf(InvalidRequestError);
  });
});
