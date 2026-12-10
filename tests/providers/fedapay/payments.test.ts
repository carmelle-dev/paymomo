import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  type CollectInput,
  createClient,
  InvalidRequestError,
  ProviderUnavailableError,
  TransactionNotFoundError,
} from '../../../src';
import { type FedapayConfig, fedapay } from '../../../src/providers/fedapay';

const api = 'https://sandbox-api.fedapay.com/v1';
const config: FedapayConfig = { secretKey: 'sk_sandbox_secret', env: 'sandbox' };
const client = createClient({ provider: fedapay(config) });
const input: CollectInput = {
  amount: 5000,
  currency: 'XOF',
  phone: '+2290197000000',
  reference: 'CMD-1042',
};
const stored = {
  id: 77,
  merchant_reference: 'CMD-1042',
  amount: 5000,
  status: 'pending',
  custom_metadata: { phone: '+2290197000000' },
  created_at: '2026-12-09T10:00:00.000Z',
};

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

interface Call {
  path: string;
  auth: string | null;
  body: unknown;
}

/** Mocks the three collect steps and records every request. */
function mockCollect(overrides: { create?: () => Response; send?: number } = {}) {
  const calls: Call[] = [];
  const record = async (request: Request, path: string) => {
    calls.push({
      path,
      auth: request.headers.get('authorization'),
      body: await request.json().catch(() => undefined),
    });
  };
  server.use(
    http.post(`${api}/transactions`, async ({ request }) => {
      await record(request, 'create');
      return (
        overrides.create?.() ?? HttpResponse.json({ 'v1/transaction': stored }, { status: 201 })
      );
    }),
    http.post(`${api}/transactions/:id/token`, async ({ request }) => {
      await record(request, 'token');
      return HttpResponse.json({ token: 'tok', url: 'https://pay.test' });
    }),
    http.post(`${api}/:mode`, async ({ request, params }) => {
      await record(request, `send:${params.mode}`);
      return HttpResponse.json([{ status: 'sent' }], { status: overrides.send ?? 200 });
    }),
  );
  return calls;
}

function mockGet(body: unknown, status = 200) {
  server.use(
    http.get(`${api}/transactions/:id`, () => HttpResponse.json(body as object, { status })),
  );
}

describe('configuration', () => {
  it.each([
    ['no environment', { env: undefined }],
    ['no secret key', { secretKey: '' }],
  ])('rejects %s', (_label, change) => {
    expect(() => fedapay({ ...config, ...change } as FedapayConfig)).toThrow(InvalidRequestError);
  });
});

describe('collect', () => {
  it('creates the transaction, gets a token, then starts the payment', async () => {
    const calls = mockCollect();

    const tx = await client.collect({
      ...input,
      description: 'Order 1042',
      callbackUrl: 'https://example.com/back',
    });

    expect(calls.map((call) => call.path)).toEqual(['create', 'token', 'send:momo_test']);
    expect(calls.every((call) => call.auth === 'Bearer sk_sandbox_secret')).toBe(true);
    expect(calls[0]?.body).toEqual({
      description: 'Order 1042',
      amount: 5000,
      currency: { iso: 'XOF' },
      merchant_reference: 'CMD-1042',
      callback_url: 'https://example.com/back',
      customer: { phone_number: { number: '+2290197000000', country: 'bj' } },
      custom_metadata: { phone: '+2290197000000' },
    });
    expect(calls[2]?.body).toEqual({
      token: 'tok',
      phone_number: { number: '+2290197000000', country: 'bj' },
    });
    expect(tx).toMatchObject({
      id: '77',
      reference: 'CMD-1042',
      provider: 'fedapay',
      status: 'pending',
      amount: 5000,
      currency: 'XOF',
      phone: '+2290197000000',
      createdAt: '2026-12-09T10:00:00.000Z',
    });
  });

  it('sends momo_test whatever the country and operator in sandbox', async () => {
    const calls = mockCollect();

    await client.collect({ ...input, phone: '+2250700000000', operator: 'moov' });

    expect(calls.map((call) => call.path)).toEqual(['create', 'token', 'send:momo_test']);
  });

  it.each([
    ['mtn', '+2290197000000', 'send:mtn_open'],
    ['moov', '+2290197000000', 'send:moov'],
    ['celtiis', '+2290197000000', 'send:sbin'],
    ['mtn', '+2250700000000', 'send:mtn_ci'],
    ['moov', '+22890000000', 'send:moov_tg'],
  ] as const)(
    'uses the %s mode of the country of %s in production',
    async (operator, phone, step) => {
      const paths: string[] = [];
      const live = 'https://api.fedapay.com/v1';
      server.use(
        http.post(`${live}/transactions`, () =>
          HttpResponse.json({ 'v1/transaction': stored }, { status: 201 }),
        ),
        http.post(`${live}/transactions/:id/token`, () => HttpResponse.json({ token: 'tok' })),
        http.post(`${live}/:mode`, ({ params }) => {
          paths.push(`send:${params.mode}`);
          return HttpResponse.json({});
        }),
      );
      const production = createClient({
        provider: fedapay({ secretKey: 'sk_live_secret', env: 'production' }),
      });

      await production.collect({ ...input, phone, operator });

      expect(paths).toEqual([step]);
    },
  );

  it.each([
    ['an operator that does not exist in the country', { phone: '+22890000000' }],
    ['a country FedaPay does not serve here', { phone: '+221771234567' }],
  ])('rejects %s without calling FedaPay', async (_label, change) => {
    const calls = mockCollect();
    const client = createClient({
      provider: fedapay({ secretKey: 'sk_live_secret', env: 'production' }),
    });

    await expect(client.collect({ ...input, ...change })).rejects.toBeInstanceOf(
      InvalidRequestError,
    );
    expect(calls).toHaveLength(0);
  });

  it('rejects an invalid operator', async () => {
    await expect(client.collect({ ...input, operator: 'orange' as 'mtn' })).rejects.toBeInstanceOf(
      InvalidRequestError,
    );
  });

  // Rule 5: one merchant reference, one transaction.
  it('picks up the existing transaction when the reference was already used', async () => {
    const calls = mockCollect({ create: () => HttpResponse.json({}, { status: 422 }) });
    server.use(
      http.get(`${api}/transactions/merchant/CMD-1042`, () =>
        HttpResponse.json({ 'v1/transaction': stored }),
      ),
    );

    await expect(client.collect(input)).resolves.toMatchObject({ id: '77', status: 'pending' });
    expect(calls.map((call) => call.path)).toEqual(['create', 'token', 'send:momo_test']);
  });

  it('does not start a payment again for a transaction that is no longer pending', async () => {
    const calls = mockCollect({ create: () => HttpResponse.json({}, { status: 422 }) });
    server.use(
      http.get(`${api}/transactions/merchant/CMD-1042`, () =>
        HttpResponse.json({ 'v1/transaction': { ...stored, status: 'approved' } }),
      ),
    );

    await client.collect(input);

    expect(calls.map((call) => call.path)).toEqual(['create']);
  });

  it('rejects a reference reused for another payment', async () => {
    mockCollect({ create: () => HttpResponse.json({}, { status: 422 }) });
    server.use(
      http.get(`${api}/transactions/merchant/CMD-1042`, () =>
        HttpResponse.json({ 'v1/transaction': stored }),
      ),
    );

    await expect(client.collect({ ...input, amount: 9000 })).rejects.toBeInstanceOf(
      InvalidRequestError,
    );
  });

  it('throws when FedaPay refuses the creation and knows no such reference', async () => {
    mockCollect({ create: () => HttpResponse.json({}, { status: 422 }) });
    server.use(
      http.get(
        `${api}/transactions/merchant/CMD-1042`,
        () => new HttpResponse(null, { status: 404 }),
      ),
    );

    await expect(client.collect(input)).rejects.toBeInstanceOf(InvalidRequestError);
  });

  it('throws when FedaPay refuses to start the payment', async () => {
    mockCollect({ send: 422 });

    await expect(client.collect(input)).rejects.toBeInstanceOf(InvalidRequestError);
  });
});

// One transaction must never get two payment requests.
describe('retries', () => {
  const lookup = (transaction: object) =>
    http.get(`${api}/transactions/merchant/CMD-1042`, () =>
      HttpResponse.json({ 'v1/transaction': transaction }),
    );
  const duplicate = () => HttpResponse.json({}, { status: 422 });

  it('does not send a payment request again once one was accepted', async () => {
    const calls = mockCollect({ create: duplicate });
    server.use(lookup({ ...stored, mode: 'momo_test' }));

    await expect(client.collect(input)).resolves.toMatchObject({ id: '77', status: 'pending' });
    expect(calls.map((call) => call.path)).toEqual(['create']);
  });

  it('shares one request between simultaneous identical calls', async () => {
    const calls = mockCollect();

    const [first, second] = await Promise.all([client.collect(input), client.collect(input)]);

    expect(second).toEqual(first);
    expect(calls.map((call) => call.path)).toEqual(['create', 'token', 'send:momo_test']);
  });

  it.each([
    ['HTML', () => new HttpResponse('<html></html>', { status: 201 })],
    ['an empty object', () => HttpResponse.json({}, { status: 201 })],
  ])('does not report %s after a success status as a refusal', async (_label, create) => {
    mockCollect({ create });

    await expect(client.collect(input)).rejects.toBeInstanceOf(ProviderUnavailableError);
  });

  it('rejects a zero amount', async () => {
    mockGet({ ...stored, amount: 0 });

    await expect(client.getStatus('77')).rejects.toBeInstanceOf(ProviderUnavailableError);
  });
});

describe('getStatus', () => {
  it.each([
    ['wrapped', { 'v1/transaction': stored }],
    ['not wrapped', stored],
  ])('reads a pending transaction (%s response)', async (_label, body) => {
    mockGet(body);

    // Rule 10 equivalent: no provider id while pending, even if FedaPay already sends a key.
    await expect(client.getStatus('77')).resolves.toStrictEqual({
      id: '77',
      reference: 'CMD-1042',
      provider: 'fedapay',
      status: 'pending',
      amount: 5000,
      currency: 'XOF',
      phone: '+2290197000000',
      createdAt: '2026-12-09T10:00:00.000Z',
      raw: expect.anything(),
    });
  });

  it.each([
    ['approved', 'successful', undefined],
    ['transferred', 'successful', undefined],
    ['declined', 'failed', 'unknown'],
    ['canceled', 'cancelled', 'unknown'],
    ['expired', 'expired', 'timeout'],
  ])('maps %s to %s', async (fedapayStatus, status, failureReason) => {
    mockGet({ ...stored, status: fedapayStatus, transaction_key: 'KEY-1' });

    const tx = await client.getStatus('77');

    expect(tx.status).toBe(status);
    expect(tx.failureReason).toBe(failureReason);
    expect(tx.providerTransactionId).toBe('KEY-1');
  });

  it.each(['refunded', 'something_new'])('throws on the status %s', async (status) => {
    mockGet({ ...stored, status });

    await expect(client.getStatus('77')).rejects.toBeInstanceOf(ProviderUnavailableError);
  });

  it('throws on an unknown id', async () => {
    mockGet({}, 404);

    await expect(client.getStatus('77')).rejects.toBeInstanceOf(TransactionNotFoundError);
  });

  it('throws on a transaction that paymomo did not create', async () => {
    mockGet({ id: 5, status: 'approved', amount: 100 });

    await expect(client.getStatus('5')).rejects.toBeInstanceOf(TransactionNotFoundError);
  });

  it.each(['../customers', '1/2', 'abc', '1.5'])(
    'never calls FedaPay with the id %s',
    async (id) => {
      await expect(client.getStatus(id)).rejects.toBeInstanceOf(TransactionNotFoundError);
    },
  );
});
