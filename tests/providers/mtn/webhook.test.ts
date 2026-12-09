import { inspect } from 'node:util';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createClient,
  InvalidRequestError,
  InvalidSignatureError,
  TransactionNotFoundError,
} from '../../../src';
import { mtn } from '../../../src/providers/mtn';

const baseUrl = 'https://sandbox.momodeveloper.mtn.com';
const payUrl = `${baseUrl}/collection/v1_0/requesttopay`;
const client = createClient({
  provider: mtn({ subscriptionKey: 'sub', apiUser: 'user', apiKey: 'key', env: 'sandbox' }),
});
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

/** Makes the status API answer, and records the ids it is asked about. */
function mockStatus(body: object, status = 200) {
  const asked: string[] = [];
  server.use(
    http.get(`${payUrl}/:id`, ({ params }) => {
      asked.push(String(params.id));
      return HttpResponse.json(body, { status });
    }),
  );
  return asked;
}

async function collectedId() {
  server.use(http.post(payUrl, () => new HttpResponse(null, { status: 202 })));
  const tx = await client.collect({
    amount: 5000,
    currency: 'XOF',
    phone: '+2290197000000',
    reference: 'CMD-1042',
  });
  return tx.id;
}

const webhook = (body: unknown) => ({ body: JSON.stringify(body), headers: {} });

describe('mtn parseWebhook', () => {
  it('looks the transaction up again from the merchant reference', async () => {
    const asked = mockStatus({ ...payment, status: 'SUCCESSFUL', financialTransactionId: '42' });
    const id = await collectedId();

    const event = await client.parseWebhook(webhook({ ...payment, status: 'SUCCESSFUL' }));

    expect(asked).toEqual([id]);
    expect(event).toMatchObject({
      type: 'transaction.updated',
      provider: 'mtn',
      signatureVerified: false,
      raw: { externalId: 'CMD-1042' },
      transaction: { id, status: 'successful', providerTransactionId: '42' },
    });
  });

  // Rule 3: a webhook is never proof of payment.
  it('ignores a status claimed by the webhook', async () => {
    mockStatus({ ...payment, status: 'PENDING' });

    const event = await client.parseWebhook(webhook({ ...payment, status: 'SUCCESSFUL' }));

    expect(event.transaction.status).toBe('pending');
  });

  it('reports a failure that the webhook does not mention', async () => {
    mockStatus({ ...payment, status: 'FAILED', reason: 'NOT_ENOUGH_FUNDS' });

    const event = await client.parseWebhook(webhook({ ...payment, status: 'SUCCESSFUL' }));

    expect(event.transaction).toMatchObject({
      status: 'failed',
      failureReason: 'insufficient_funds',
    });
  });

  it('accepts a body received as bytes', async () => {
    mockStatus({ ...payment, status: 'SUCCESSFUL' });

    const event = await client.parseWebhook({
      body: Buffer.from(JSON.stringify(payment)),
      headers: {},
    });

    expect(event.transaction.status).toBe('successful');
  });

  it('throws when the transaction is unknown', async () => {
    mockStatus({}, 404);

    await expect(client.parseWebhook(webhook(payment))).rejects.toBeInstanceOf(
      TransactionNotFoundError,
    );
  });

  it.each([
    ['not JSON', 'not json'],
    ['a JSON array', '[]'],
    ['a JSON string', '"x"'],
    ['without externalId', JSON.stringify({ status: 'SUCCESSFUL' })],
    ['with an empty externalId', JSON.stringify({ externalId: '' })],
    ['with a numeric externalId', JSON.stringify({ externalId: 1042 })],
  ])('rejects a body that is %s, without calling MTN', async (_label, body) => {
    const asked = mockStatus(payment);

    await expect(client.parseWebhook({ body, headers: {} })).rejects.toBeInstanceOf(
      InvalidRequestError,
    );
    expect(asked).toHaveLength(0);
  });

  // Rule 8: no phone number in errors.
  it('never puts the body in the error', async () => {
    const error = await client
      .parseWebhook({ body: '{"payer":"+2290197000000"', headers: {} })
      .catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(inspect(error)).not.toContain('2290197000000');
  });

  // Rule 11: the raw body is mandatory.
  it('rejects a body already parsed as JSON', async () => {
    await expect(
      client.parseWebhook({ body: payment as unknown as string, headers: {} }),
    ).rejects.toBeInstanceOf(InvalidSignatureError);
  });
});
