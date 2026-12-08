import { describe, expect, it, vi } from 'vitest';
import {
  type CollectInput,
  createClient,
  InvalidAmountError,
  InvalidPhoneError,
  InvalidRequestError,
  InvalidSignatureError,
  type PaymentProvider,
  type Transaction,
  TransactionNotFoundError,
  type WebhookEvent,
  type WebhookRequest,
} from '../../src';

const input: CollectInput = {
  amount: 5000,
  currency: 'XOF',
  phone: '01 97 00 00 00',
  reference: 'CMD-1042',
};

const transaction: Transaction = {
  id: 'tx-1',
  reference: 'CMD-1042',
  provider: 'mtn',
  status: 'pending',
  amount: 5000,
  currency: 'XOF',
  phone: '+2290197000000',
  createdAt: '2026-12-08T12:00:00.000Z',
  raw: {},
};

const event: WebhookEvent = {
  type: 'transaction.updated',
  provider: 'mtn',
  signatureVerified: false,
  transaction,
  raw: {},
};

function setup(overrides: Partial<Transaction> = {}) {
  const provider = {
    name: 'mtn',
    capabilities: { countries: ['BJ'], currencies: ['XOF'], payout: false, refund: false },
    collect: vi.fn(async () => ({ ...transaction, ...overrides })),
    getStatus: vi.fn(async () => ({ ...transaction, ...overrides })),
    parseWebhook: vi.fn(async () => event),
  } satisfies PaymentProvider;

  return { provider, client: createClient({ provider }) };
}

describe('collect', () => {
  it('delegates with the phone number in E.164', async () => {
    const { client, provider } = setup();

    await expect(client.collect(input)).resolves.toEqual(transaction);
    expect(provider.collect).toHaveBeenCalledWith({ ...input, phone: '+2290197000000' });
  });

  it.each([
    ['a decimal amount', { amount: 10.5 }, InvalidAmountError],
    ['an unknown currency', { currency: 'USD' }, InvalidAmountError],
    ['a currency the provider does not support', { currency: 'EUR' }, InvalidAmountError],
    ['an invalid phone number', { phone: '123' }, InvalidPhoneError],
    // Rule 5: the merchant reference protects against double charges.
    ['a blank reference', { reference: '  ' }, InvalidRequestError],
    ['a missing reference', { reference: undefined }, InvalidRequestError],
  ])('rejects %s without calling the provider', async (_label, change, ErrorClass) => {
    const { client, provider } = setup();

    const result = client.collect({ ...input, ...change } as CollectInput);

    await expect(result).rejects.toBeInstanceOf(ErrorClass);
    expect(provider.collect).not.toHaveBeenCalled();
  });

  // Rule 2: collect() always returns pending.
  it.each(['successful', 'failed', 'cancelled', 'expired'] as const)(
    'returns pending even if the provider says %s',
    async (status) => {
      const { client } = setup({
        status,
        failureReason: 'unknown',
        providerTransactionId: 'fin-1',
      });

      await expect(client.collect(input)).resolves.toStrictEqual(transaction);
    },
  );

  // Rule 6: nothing is stored, so the provider is the one that detects duplicates.
  it('keeps no memory of previous references', async () => {
    const { client, provider } = setup();

    await client.collect(input);
    await client.collect(input);

    expect(provider.collect).toHaveBeenCalledTimes(2);
  });
});

describe('getStatus', () => {
  it('returns the provider answer', async () => {
    const { client, provider } = setup({ status: 'successful' });

    await expect(client.getStatus('tx-1')).resolves.toMatchObject({ status: 'successful' });
    expect(provider.getStatus).toHaveBeenCalledWith('tx-1');
  });

  it('rejects an empty id without calling the provider', async () => {
    const { client, provider } = setup();

    await expect(client.getStatus('')).rejects.toBeInstanceOf(TransactionNotFoundError);
    expect(provider.getStatus).not.toHaveBeenCalled();
  });
});

// Rule 11: the raw body is mandatory.
describe('parseWebhook', () => {
  it.each([
    ['a string', '{}'],
    ['a Buffer', Buffer.from('{}')],
  ])('delegates when the body is %s', async (_label, body) => {
    const { client, provider } = setup();

    await expect(client.parseWebhook({ body, headers: {} })).resolves.toBe(event);
    expect(provider.parseWebhook).toHaveBeenCalledWith({ body, headers: {} });
  });

  it.each([
    ['parsed JSON', { id: 'tx-1' }],
    ['missing', undefined],
  ])('rejects a body that is %s', async (_label, body) => {
    const { client, provider } = setup();

    const result = client.parseWebhook({ body, headers: {} } as unknown as WebhookRequest);

    await expect(result).rejects.toBeInstanceOf(InvalidSignatureError);
    expect(provider.parseWebhook).not.toHaveBeenCalled();
  });
});
