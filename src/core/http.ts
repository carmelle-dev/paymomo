import { AuthenticationError, InvalidRequestError, ProviderUnavailableError } from './errors';

export const DEFAULT_TIMEOUT_MS = 30_000;

export interface HttpRequest {
  method: 'GET' | 'POST';
  url: string;
  headers?: Record<string, string>;
  /** Sent as a JSON body. */
  json?: unknown;
  timeoutMs?: number;
}

export interface HttpResponse {
  status: number;
  /** Parsed JSON, the raw text if it is not JSON, or undefined if the body is empty. */
  body: unknown;
}

/** Never retries: a failed payment request may still have reached the provider. */
export async function httpRequest(request: HttpRequest): Promise<HttpResponse> {
  const { method, url, json, timeoutMs = DEFAULT_TIMEOUT_MS } = request;
  if (!URL.canParse(url)) throw new InvalidRequestError('Invalid baseUrl');
  // Host only: paths and queries may carry sensitive data.
  const target = `${method} ${new URL(url).host}`;

  let status: number;
  let text: string;
  try {
    const response = await fetch(url, {
      method,
      headers: {
        ...(json === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...request.headers,
      },
      ...(json === undefined ? {} : { body: JSON.stringify(json) }),
      // A redirect could forward API keys to another host.
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    status = response.status;
    text = await response.text();
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    // No `cause`: fetch can quote API keys in its errors.
    throw new ProviderUnavailableError(
      timedOut ? `${target} timed out after ${timeoutMs} ms` : `${target} failed: network error`,
    );
  }

  if (status === 401 || status === 403) {
    throw new AuthenticationError(`${target} rejected the credentials (HTTP ${status})`);
  }
  if (status === 429 || status >= 500) {
    throw new ProviderUnavailableError(`${target} returned HTTP ${status}`);
  }

  return { status, body: parseBody(text) };
}

function parseBody(text: string): unknown {
  if (text === '') return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
