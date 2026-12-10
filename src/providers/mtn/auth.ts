import { randomUUID } from 'node:crypto';
import { InvalidRequestError, ProviderUnavailableError } from '../../core/errors';
import { httpRequest } from '../../core/http';
import type { Environment } from '../../core/types';

const BASE_URLS: Record<Environment, string> = {
  sandbox: 'https://sandbox.momodeveloper.mtn.com',
  // MTN production hosts have changed and can vary by country: `baseUrl` overrides this.
  production: 'https://proxy.momoapi.mtn.com',
};

/** A token is renewed this long before it expires, so it cannot expire mid-request. */
const EXPIRY_MARGIN_MS = 60_000;

/** Rule 9: the environment is mandatory, there is no default. */
export function resolveBaseUrl(env: Environment, baseUrl?: string): string {
  if (!Object.hasOwn(BASE_URLS, env)) {
    throw new InvalidRequestError("env must be 'sandbox' or 'production'");
  }
  return baseUrl || BASE_URLS[env];
}

export interface TokenSourceConfig {
  baseUrl: string;
  subscriptionKey: string;
  apiUser: string;
  apiKey: string;
}

/**
 * Rule 8: returns a function giving a Collection access token, cached in memory until it expires.
 * Simultaneous callers share a single token request.
 */
export function createTokenSource(config: TokenSourceConfig) {
  let cached: { token: string; expiresAt: number } | undefined;
  let pending: Promise<string> | undefined;

  async function fetchToken(): Promise<string> {
    const requestedAt = Date.now();
    const credentials = Buffer.from(`${config.apiUser}:${config.apiKey}`).toString('base64');
    const { status, body } = await httpRequest({
      method: 'POST',
      url: `${config.baseUrl}/collection/token/`,
      headers: {
        Authorization: `Basic ${credentials}`,
        'Ocp-Apim-Subscription-Key': config.subscriptionKey,
      },
    });

    const { access_token, expires_in } = (body ?? {}) as Record<string, unknown>;
    if (status !== 200 || typeof access_token !== 'string' || typeof expires_in !== 'number') {
      throw new ProviderUnavailableError(`MTN did not return a token (HTTP ${status})`);
    }

    cached = {
      token: access_token,
      expiresAt: requestedAt + expires_in * 1000 - EXPIRY_MARGIN_MS,
    };
    return access_token;
  }

  async function getToken(): Promise<string> {
    if (cached && Date.now() < cached.expiresAt) return cached.token;
    // Cleared once settled, so a failure is never cached.
    pending ??= fetchToken().finally(() => {
      pending = undefined;
    });
    return pending;
  }

  /** Forgets the cached token. */
  const clear = () => {
    cached = undefined;
  };
  return Object.assign(getToken, { clear });
}

export interface SandboxCredentialsInput {
  /** Primary key of your Collection subscription. */
  subscriptionKey: string;
  /** Domain that receives callbacks, without protocol, e.g. example.com. */
  callbackHost: string;
}

/**
 * Creates an API user and its API key in the MTN **sandbox**.
 * In production, MTN gives you these credentials in its partner portal.
 */
export async function createSandboxCredentials(
  input: SandboxCredentialsInput,
): Promise<{ apiUser: string; apiKey: string }> {
  const url = `${BASE_URLS.sandbox}/v1_0/apiuser`;
  const headers = { 'Ocp-Apim-Subscription-Key': input.subscriptionKey };
  const apiUser = randomUUID();

  const user = await httpRequest({
    method: 'POST',
    url,
    headers: { ...headers, 'X-Reference-Id': apiUser },
    json: { providerCallbackHost: input.callbackHost },
  });
  if (user.status !== 201) {
    throw new InvalidRequestError(`MTN refused to create the API user (HTTP ${user.status})`);
  }

  const key = await httpRequest({ method: 'POST', url: `${url}/${apiUser}/apikey`, headers });
  const { apiKey } = (key.body ?? {}) as Record<string, unknown>;
  if (key.status !== 201 || typeof apiKey !== 'string') {
    throw new InvalidRequestError(`MTN refused to create the API key (HTTP ${key.status})`);
  }

  return { apiUser, apiKey };
}
