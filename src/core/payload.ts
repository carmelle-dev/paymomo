import { InvalidRequestError } from './errors';

export function parsePayload(body: string | Uint8Array, source: string): Record<string, unknown> {
  try {
    const text = typeof body === 'string' ? body : new TextDecoder().decode(body);
    const payload: unknown = JSON.parse(text);
    if (typeof payload === 'object' && payload !== null && !Array.isArray(payload)) {
      return payload as Record<string, unknown>;
    }
  } catch {
    // The body is not quoted: it holds customer data.
  }
  throw new InvalidRequestError(`${source} body is not a JSON object`);
}
