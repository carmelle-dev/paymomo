import { inspect } from 'node:util';
import { delay, HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AuthenticationError, ProviderUnavailableError } from '../../src';
import { httpRequest } from '../../src/core/http';

const url = 'https://provider.test/pay';
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('httpRequest', () => {
  it('sends JSON with the given headers and parses the response', async () => {
    server.use(
      http.post(url, async ({ request }) =>
        HttpResponse.json({
          received: await request.json(),
          type: request.headers.get('content-type'),
          key: request.headers.get('x-key'),
        }),
      ),
    );

    const response = await httpRequest({
      method: 'POST',
      url,
      headers: { 'X-Key': 'abc' },
      json: { amount: 5000 },
    });

    expect(response).toEqual({
      status: 200,
      body: { received: { amount: 5000 }, type: 'application/json', key: 'abc' },
    });
  });

  it.each([
    ['an empty body', '', undefined],
    ['a non-JSON body', 'Accepted', 'Accepted'],
  ])('handles %s', async (_label, sent, expected) => {
    server.use(http.get(url, () => new HttpResponse(sent, { status: 202 })));

    await expect(httpRequest({ method: 'GET', url })).resolves.toEqual({
      status: 202,
      body: expected,
    });
  });

  it.each([400, 404, 409])('returns HTTP %i for the adapter to interpret', async (status) => {
    server.use(http.get(url, () => HttpResponse.json({ code: 'X' }, { status })));

    await expect(httpRequest({ method: 'GET', url })).resolves.toEqual({
      status,
      body: { code: 'X' },
    });
  });

  it.each([
    [401, AuthenticationError],
    [403, AuthenticationError],
    [429, ProviderUnavailableError],
    [500, ProviderUnavailableError],
    [503, ProviderUnavailableError],
  ])('throws on HTTP %i', async (status, ErrorClass) => {
    server.use(http.get(url, () => new HttpResponse(null, { status })));

    await expect(httpRequest({ method: 'GET', url })).rejects.toBeInstanceOf(ErrorClass);
  });

  it('throws on a network error', async () => {
    server.use(http.get(url, () => HttpResponse.error()));

    await expect(httpRequest({ method: 'GET', url })).rejects.toThrow(
      new ProviderUnavailableError('GET provider.test failed: network error'),
    );
  });

  it('throws after the timeout', async () => {
    server.use(
      http.get(url, async () => {
        await delay('infinite');
        return new HttpResponse();
      }),
    );

    await expect(httpRequest({ method: 'GET', url, timeoutMs: 20 })).rejects.toThrow(
      'GET provider.test timed out after 20 ms',
    );
  });

  it('calls the provider only once when it fails', async () => {
    let calls = 0;
    server.use(
      http.post(url, () => {
        calls += 1;
        return new HttpResponse(null, { status: 500 });
      }),
    );

    await expect(httpRequest({ method: 'POST', url })).rejects.toThrow();
    expect(calls).toBe(1);
  });

  // Rule 8: no key, token or phone number in errors.
  it('never leaks keys or phone numbers in errors', async () => {
    server.use(http.post(url, () => new HttpResponse('+2290197000000', { status: 500 })));

    const attempts = [
      { headers: { Authorization: 'Bearer secret-token' } },
      // A line break makes fetch itself reject the header, quoting its value.
      { headers: { Authorization: 'Bearer secret-token\nx' } },
    ];

    for (const attempt of attempts) {
      const error = await httpRequest({
        method: 'POST',
        url: `${url}?phone=2290197000000`,
        json: { phone: '+2290197000000' },
        ...attempt,
      }).catch((reason: unknown) => reason);

      expect(error).toBeInstanceOf(ProviderUnavailableError);
      expect(inspect(error, { depth: 5 })).not.toMatch(/secret-token|2290197000000/);
    }
  });
});
