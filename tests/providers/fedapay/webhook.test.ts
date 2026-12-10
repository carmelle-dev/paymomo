import { createHmac } from 'node:crypto';
import { inspect } from 'node:util';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  createClient,
  InvalidRequestError,
  InvalidSignatureError,
  TransactionNotFoundError,
} from '../../../src';
import { fedapay } from '../../../src/providers/fedapay';

const api = 'https://sandbox-api.fedapay.com/v1';
const secret = 'wh_sandbox_test';
const client = createClient({
  provider: fedapay({ secretKey: 'sk_sandbox_x', webhookSecret: secret, env: 'sandbox' }),
});
const stored = {
  id: 77,
  merchant_reference: 'CMD-1042',
  amount: 5000,
  status: 'approved',
  custom_metadata: { phone: '+2290197000000' },
};
const event = { name: 'transaction.approved', entity: { id: 77, status: 'approved' } };

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

/** Makes the status API answer, and records the ids it is asked about. */
function mockStatus(body: object = stored, status = 200) {
  const asked: string[] = [];
  server.use(
    http.get(`${api}/transactions/:id`, ({ params }) => {
      asked.push(String(params.id));
      return HttpResponse.json(body, { status });
    }),
  );
  return asked;
}

const now = () => Math.floor(Date.now() / 1000);
const hmac = (body: string, t: number, key = secret) =>
  createHmac('sha256', key).update(`${t}.${body}`).digest('hex');

function signed(payload: unknown, t = now()) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return { body, headers: { 'x-fedapay-signature': `t=${t},s=${hmac(body, t)}` } };
}

describe('fedapay parseWebhook', () => {
  it('verifies the signature, then reads the status from the API', async () => {
    const asked = mockStatus();

    const result = await client.parseWebhook(signed(event));

    expect(asked).toEqual(['77']);
    expect(result).toMatchObject({
      type: 'transaction.updated',
      provider: 'fedapay',
      signatureVerified: true,
      raw: event,
      transaction: { id: '77', reference: 'CMD-1042', status: 'successful' },
    });
  });

  // Rule 3: even a signed webhook is not proof of payment.
  it('ignores the status claimed by the webhook', async () => {
    mockStatus({ ...stored, status: 'pending' });

    const result = await client.parseWebhook(signed(event));

    expect(result.transaction.status).toBe('pending');
  });

  it.each([
    ['bytes and web Headers', true],
    ['a capitalised header name', false],
  ])('accepts %s', async (_label, web) => {
    mockStatus();
    const { body, headers } = signed(event);
    const value = headers['x-fedapay-signature'];

    const result = await client.parseWebhook(
      web
        ? { body: Buffer.from(body), headers: new Headers(headers) }
        : { body, headers: { 'X-FEDAPAY-SIGNATURE': value } },
    );

    expect(result.signatureVerified).toBe(true);
  });

  it('accepts one valid signature among several', async () => {
    mockStatus();
    const t = now();
    const body = JSON.stringify(event);

    await expect(
      client.parseWebhook({
        body,
        headers: { 'x-fedapay-signature': `t=${t},s=abc,s=${hmac(body, t)}` },
      }),
    ).resolves.toBeDefined();
  });

  it('falls back to object_id', async () => {
    const asked = mockStatus();

    await client.parseWebhook(signed({ type: 'transaction.updated', object_id: 77 }));

    expect(asked).toEqual(['77']);
  });

  // Rule 11 and invalid signatures: nothing reaches the API.
  const body = JSON.stringify(event);
  it.each([
    ['no header', body, undefined],
    ['a malformed header', body, 'nonsense'],
    ['no signature', body, `t=${now()}`],
    ['a wrong secret', body, `t=${now()},s=${hmac(body, now(), 'wh_other')}`],
    ['an altered body', body.replace('77', '78'), `t=${now()},s=${hmac(body, now())}`],
    ['an old timestamp', body, `t=${now() - 301},s=${hmac(body, now() - 301)}`],
    ['a future timestamp', body, `t=${now() + 400},s=${hmac(body, now() + 400)}`],
    ['a non-numeric timestamp', body, `t=abc,s=${hmac(body, now())}`],
  ])('rejects %s', async (_label, sent, header) => {
    const asked = mockStatus();

    const result = client.parseWebhook({
      body: sent,
      headers: { 'x-fedapay-signature': header },
    });

    await expect(result).rejects.toBeInstanceOf(InvalidSignatureError);
    expect(asked).toHaveLength(0);
  });

  it.each([
    ['not JSON', 'not json'],
    ['an array', '[]'],
    ['an event about something else', JSON.stringify({ name: 'customer.created', object_id: 1 })],
    ['without an id', JSON.stringify({ name: 'transaction.approved' })],
  ])('rejects a signed body that is %s', async (_label, sent) => {
    const asked = mockStatus();

    await expect(client.parseWebhook(signed(sent))).rejects.toBeInstanceOf(InvalidRequestError);
    expect(asked).toHaveLength(0);
  });

  it('throws when the transaction is unknown', async () => {
    mockStatus({}, 404);

    await expect(client.parseWebhook(signed(event))).rejects.toBeInstanceOf(
      TransactionNotFoundError,
    );
  });

  it('requires the webhook secret', async () => {
    const withoutSecret = createClient({
      provider: fedapay({ secretKey: 'sk_sandbox_x', env: 'sandbox' }),
    });

    await expect(withoutSecret.parseWebhook(signed(event))).rejects.toBeInstanceOf(
      InvalidRequestError,
    );
  });

  // Rule 8: no secret in errors.
  it('never puts the secret in errors', async () => {
    const error = await client
      .parseWebhook({ body: '{}', headers: { 'x-fedapay-signature': `t=${now()},s=bad` } })
      .catch((reason: unknown) => reason);

    expect(inspect(error)).not.toContain(secret);
  });
});
