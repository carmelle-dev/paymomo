import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type CollectInput,
  createClient,
  InvalidRequestError,
  ProviderUnavailableError,
  TransactionNotFoundError,
} from '../../../src';
import { type MtnConfig, mtn } from '../../../src/providers/mtn';

const baseUrl = 'https://sandbox.momodeveloper.mtn.com';
const payUrl = `${baseUrl}/collection/v1_0/requesttopay`;
const id = '11111111-1111-4111-8111-111111111111';
const config: MtnConfig = {
  subscriptionKey: 'sub',
  apiUser: 'user',
  apiKey: 'key',
  env: 'sandbox',
};
const input: CollectInput = {
  amount: 5000,
  currency: 'XOF',
  phone: '+2290197000000',
  reference: 'CMD-1042',
};
const payment = {
  amount: '5000',
  currency: 'EUR',
  externalId: 'CMD-1042',
  payer: { partyIdType: 'MSISDN', partyId: '2290197000000' },
};

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
beforeEach(() =>
  server.use(
    http.post(`${baseUrl}/collection/token/`, () =>
      HttpResponse.json({ access_token: 'token', expires_in: 3600 }),
    ),
  ),
);
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const client = createClient({ provider: mtn(config) });

/** Accepts payment requests and records them. */
function mockPay(status = 202) {
  const requests: { headers: Headers; body: unknown }[] = [];
  server.use(
    http.post(payUrl, async ({ request }) => {
      requests.push({ headers: request.headers, body: await request.json() });
      return new HttpResponse(null, { status });
    }),
  );
  return requests;
}

function mockStatus(body: object, status = 200) {
  server.use(http.get(`${payUrl}/:id`, () => HttpResponse.json(body, { status })));
}

describe('configuration', () => {
  it.each([
    ['no environment', { env: undefined }],
    ['no subscription key', { subscriptionKey: '' }],
    ['no API user', { apiUser: '' }],
    ['no API key', { apiKey: '' }],
    ['production without a target environment', { env: 'production' }],
  ])('rejects %s', (_label, change) => {
    expect(() => mtn({ ...config, ...change } as MtnConfig)).toThrow(InvalidRequestError);
  });

  // Rule 9: EUR is a sandbox-only currency.
  it('does not accept EUR in production', () => {
    const provider = mtn({ ...config, env: 'production', targetEnvironment: 'mtnbenin' });

    expect(provider.capabilities.currencies).toEqual(['XOF', 'XAF']);
  });
});

describe('collect', () => {
  it('sends the request and returns a pending transaction', async () => {
    const requests = mockPay();

    const tx = await client.collect({
      ...input,
      description: 'Order 1042',
      callbackUrl: 'https://example.com/hook',
    });

    expect(requests[0]?.body).toEqual({
      ...payment,
      payerMessage: 'Order 1042',
      payeeNote: 'Order 1042',
    });
    expect(Object.fromEntries(requests[0]?.headers ?? [])).toMatchObject({
      authorization: 'Bearer token',
      'ocp-apim-subscription-key': 'sub',
      'x-target-environment': 'sandbox',
      'x-reference-id': tx.id,
      'x-callback-url': 'https://example.com/hook',
    });
    // Rule 9: the sandbox imposes EUR.
    expect(tx).toMatchObject({ status: 'pending', currency: 'EUR', amount: 5000 });
    expect(tx.createdAt).toBeDefined();
  });

  it('keeps the real currency in production', async () => {
    let sent: unknown;
    server.use(
      http.post('https://proxy.momoapi.mtn.com/collection/token/', () =>
        HttpResponse.json({ access_token: 'token', expires_in: 3600 }),
      ),
      http.post(
        'https://proxy.momoapi.mtn.com/collection/v1_0/requesttopay',
        async ({ request }) => {
          sent = await request.json();
          return new HttpResponse(null, { status: 202 });
        },
      ),
    );
    const production = mtn({ ...config, env: 'production', targetEnvironment: 'mtnbenin' });

    await expect(production.collect(input)).resolves.toMatchObject({ currency: 'XOF' });
    expect(sent).toMatchObject({ currency: 'XOF' });
  });

  // Rule 5: one merchant reference, one charge.
  it('derives the same UUID v4 from the same reference', async () => {
    mockPay();

    const first = await client.collect(input);
    const again = await client.collect(input);
    const other = await client.collect({ ...input, reference: 'CMD-1043' });

    expect(first.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(again.id).toBe(first.id);
    expect(other.id).not.toBe(first.id);
  });

  it('returns the first request when it is repeated', async () => {
    mockPay(409);
    mockStatus({ ...payment, status: 'PENDING' });

    await expect(client.collect(input)).resolves.toMatchObject({
      status: 'pending',
      reference: 'CMD-1042',
    });
  });

  it('rejects a reference reused for another payment', async () => {
    mockPay(409);
    mockStatus({ ...payment, status: 'PENDING' });

    await expect(client.collect({ ...input, amount: 9000 })).rejects.toBeInstanceOf(
      InvalidRequestError,
    );
  });

  it('throws when MTN refuses the request', async () => {
    mockPay(400);

    await expect(client.collect(input)).rejects.toBeInstanceOf(InvalidRequestError);
  });
});

describe('reference namespace', () => {
  it('keeps the same ids after the API user changes', async () => {
    mockPay();
    const collectWith = (change: Partial<MtnConfig>) =>
      createClient({ provider: mtn({ ...config, ...change }) }).collect(input);

    const before = await collectWith({ referenceNamespace: 'shop' });
    const after = await collectWith({ referenceNamespace: 'shop', apiUser: 'new-user' });
    const without = await collectWith({ apiUser: 'new-user' });

    expect(after.id).toBe(before.id);
    expect(without.id).not.toBe(before.id);
  });
});

describe('revoked token', () => {
  it('fetches a new token after a 401', async () => {
    let tokens = 0;
    server.use(
      http.post(`${baseUrl}/collection/token/`, () => {
        tokens += 1;
        return HttpResponse.json({ access_token: `t${tokens}`, expires_in: 3600 });
      }),
      http.get(`${payUrl}/:id`, ({ request }) =>
        request.headers.get('authorization') === 'Bearer t1'
          ? new HttpResponse(null, { status: 401 })
          : HttpResponse.json({ ...payment, status: 'PENDING' }),
      ),
    );
    const fresh = createClient({ provider: mtn(config) });

    await expect(fresh.getStatus(id)).rejects.toThrow('rejected the credentials');
    await expect(fresh.getStatus(id)).resolves.toMatchObject({ status: 'pending' });
  });
});

describe('getStatus', () => {
  // Rule 10: no reason nor financialTransactionId while pending.
  it('reads a pending transaction', async () => {
    mockStatus({ ...payment, status: 'PENDING', reason: 'EXPIRED', financialTransactionId: '1' });

    const tx = await client.getStatus(id);

    expect(tx).toStrictEqual({
      id,
      reference: 'CMD-1042',
      provider: 'mtn',
      status: 'pending',
      amount: 5000,
      currency: 'EUR',
      phone: '+2290197000000',
      raw: expect.anything(),
    });
  });

  it('reads a successful transaction', async () => {
    mockStatus({ ...payment, status: 'SUCCESSFUL', financialTransactionId: '363440463' });

    await expect(client.getStatus(id)).resolves.toMatchObject({
      status: 'successful',
      providerTransactionId: '363440463',
    });
  });

  it.each([
    ['NOT_ENOUGH_FUNDS', 'failed', 'insufficient_funds'],
    ['APPROVAL_REJECTED', 'cancelled', 'payer_rejected'],
    ['PAYER_LIMIT_REACHED', 'failed', 'limit_reached'],
    ['PAYEE_NOT_FOUND', 'failed', 'invalid_phone'],
    ['PAYER_NOT_FOUND', 'failed', 'invalid_phone'],
    ['EXPIRED', 'expired', 'timeout'],
    ['INTERNAL_PROCESSING_ERROR', 'failed', 'provider_error'],
    ['SOMETHING_NEW', 'failed', 'unknown'],
    [{ code: 'EXPIRED', message: 'too late' }, 'expired', 'timeout'],
    [undefined, 'failed', 'unknown'],
  ])('maps reason %o to %s', async (reason, status, failureReason) => {
    mockStatus({ ...payment, status: 'FAILED', reason });

    await expect(client.getStatus(id)).resolves.toMatchObject({ status, failureReason });
  });

  it('throws on an unknown id', async () => {
    mockStatus({}, 404);

    await expect(client.getStatus(id)).rejects.toBeInstanceOf(TransactionNotFoundError);
  });

  it('never calls MTN with a malformed id', async () => {
    await expect(client.getStatus('../token')).rejects.toBeInstanceOf(TransactionNotFoundError);
  });

  it.each([
    ['an unknown status', { ...payment, status: 'MAYBE' }],
    ['a null amount', { ...payment, amount: null, status: 'SUCCESSFUL' }],
    ['an empty amount', { ...payment, amount: '', status: 'SUCCESSFUL' }],
    ['a zero amount', { ...payment, amount: '0', status: 'SUCCESSFUL' }],
    ['a decimal amount', { ...payment, amount: '10.5', status: 'SUCCESSFUL' }],
    ['no payer', { ...payment, payer: undefined, status: 'SUCCESSFUL' }],
  ])('throws on %s', async (_label, body) => {
    mockStatus(body);

    await expect(client.getStatus(id)).rejects.toBeInstanceOf(ProviderUnavailableError);
  });
});
