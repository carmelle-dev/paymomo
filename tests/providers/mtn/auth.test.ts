import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuthenticationError, InvalidRequestError, ProviderUnavailableError } from '../../../src';
import {
  createSandboxCredentials,
  createTokenSource,
  resolveBaseUrl,
} from '../../../src/providers/mtn/auth';

const baseUrl = 'https://sandbox.momodeveloper.mtn.com';
const tokenUrl = `${baseUrl}/collection/token/`;
const config = { baseUrl, subscriptionKey: 'sub', apiUser: 'user', apiKey: 'key' };
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  server.resetHandlers();
  vi.useRealTimers();
});
afterAll(() => server.close());

/** Serves token-1, token-2… and records the requests. */
function mockTokens() {
  const requests: Request[] = [];
  server.use(
    http.post(tokenUrl, ({ request }) => {
      requests.push(request);
      return HttpResponse.json({
        access_token: `token-${requests.length}`,
        token_type: 'access_token',
        expires_in: 3600,
      });
    }),
  );
  return requests;
}

// Rule 9: explicit environment.
describe('resolveBaseUrl', () => {
  it('picks the URL of the environment, unless one is given', () => {
    expect(resolveBaseUrl('sandbox')).toBe(baseUrl);
    expect(resolveBaseUrl('production')).toBe('https://proxy.momoapi.mtn.com');
    expect(resolveBaseUrl('production', 'https://other.test')).toBe('https://other.test');
  });

  it.each([undefined, 'test', 'toString'])('rejects env %s', (env) => {
    expect(() => resolveBaseUrl(env as 'sandbox')).toThrow(InvalidRequestError);
  });
});

// Rule 8: the token is cached until it expires.
describe('createTokenSource', () => {
  it('authenticates with the API user, key and subscription key', async () => {
    const requests = mockTokens();

    await expect(createTokenSource(config)()).resolves.toBe('token-1');

    expect(requests[0]?.headers.get('authorization')).toBe(
      `Basic ${Buffer.from('user:key').toString('base64')}`,
    );
    expect(requests[0]?.headers.get('ocp-apim-subscription-key')).toBe('sub');
  });

  it('reuses the token, then renews it a minute before it expires', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 0 });
    const requests = mockTokens();
    const getToken = createTokenSource(config);

    await expect(getToken()).resolves.toBe('token-1');
    vi.setSystemTime(3_539_999);
    await expect(getToken()).resolves.toBe('token-1');
    vi.setSystemTime(3_540_000);
    await expect(getToken()).resolves.toBe('token-2');
    expect(requests).toHaveLength(2);
  });

  it('shares one request between simultaneous callers', async () => {
    const requests = mockTokens();
    const getToken = createTokenSource(config);

    await expect(Promise.all([getToken(), getToken()])).resolves.toEqual(['token-1', 'token-1']);
    expect(requests).toHaveLength(1);
  });

  it('does not cache a failure', async () => {
    server.use(http.post(tokenUrl, () => new HttpResponse(null, { status: 500 }), { once: true }));
    const getToken = createTokenSource(config);

    await expect(getToken()).rejects.toBeInstanceOf(ProviderUnavailableError);

    mockTokens();
    await expect(getToken()).resolves.toBe('token-1');
  });

  it('throws AuthenticationError on bad credentials', async () => {
    server.use(http.post(tokenUrl, () => new HttpResponse(null, { status: 401 })));

    await expect(createTokenSource(config)()).rejects.toBeInstanceOf(AuthenticationError);
  });

  it.each([
    ['an unexpected status', { access_token: 't', expires_in: 3600 }, 400],
    ['no token', { expires_in: 3600 }, 200],
    ['no lifetime', { access_token: 't' }, 200],
  ])('throws when MTN returns %s', async (_label, body, status) => {
    server.use(http.post(tokenUrl, () => HttpResponse.json(body, { status })));

    await expect(createTokenSource(config)()).rejects.toBeInstanceOf(ProviderUnavailableError);
  });
});

describe('createSandboxCredentials', () => {
  const input = { subscriptionKey: 'sub', callbackHost: 'example.com' };

  it('creates the API user, then its key', async () => {
    let referenceId: string | null = null;
    let sent: unknown;
    server.use(
      http.post(`${baseUrl}/v1_0/apiuser`, async ({ request }) => {
        referenceId = request.headers.get('x-reference-id');
        sent = await request.json();
        return new HttpResponse(null, { status: 201 });
      }),
      http.post(`${baseUrl}/v1_0/apiuser/:user/apikey`, ({ params }) =>
        HttpResponse.json({ apiKey: `key-of-${params.user}` }, { status: 201 }),
      ),
    );

    const credentials = await createSandboxCredentials(input);

    expect(sent).toEqual({ providerCallbackHost: 'example.com' });
    expect(credentials).toEqual({ apiUser: referenceId, apiKey: `key-of-${referenceId}` });
  });

  it('throws when MTN refuses the user', async () => {
    server.use(http.post(`${baseUrl}/v1_0/apiuser`, () => new HttpResponse(null, { status: 400 })));

    await expect(createSandboxCredentials(input)).rejects.toBeInstanceOf(InvalidRequestError);
  });
});
