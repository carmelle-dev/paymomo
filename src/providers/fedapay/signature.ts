import { createHmac, timingSafeEqual } from 'node:crypto';
import { InvalidSignatureError } from '../../core/errors';
import type { WebhookRequest } from '../../core/types';

const HEADER = 'x-fedapay-signature';

/** Older (or future) signatures are refused, so a captured webhook cannot be replayed later. */
const TOLERANCE_SECONDS = 300;

/**
 * Rule 11: checks `X-FEDAPAY-SIGNATURE` against the raw body.
 * Same scheme as the official SDK: `t=<unix seconds>,s=<hex>`, where `s` is
 * HMAC-SHA256(secret, `${t}.${rawBody}`).
 */
export function verifySignature(request: WebhookRequest, secret: string): void {
  let timestamp: string | undefined;
  const signatures: string[] = [];
  for (const part of readHeader(request.headers).split(',')) {
    const [key, value = ''] = part.trim().split('=');
    if (key === 't') timestamp = value;
    if (key === 's') signatures.push(value);
  }

  if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) {
    throw new InvalidSignatureError('Missing or malformed X-FEDAPAY-SIGNATURE header');
  }
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) {
    throw new InvalidSignatureError('Webhook signature timestamp is too old or in the future');
  }

  const expected = Buffer.from(
    createHmac('sha256', secret).update(`${timestamp}.`).update(request.body).digest('hex'),
  );
  const matches = signatures.some((signature) => {
    const received = Buffer.from(signature);
    // Constant-time comparison, so the signature cannot be guessed from response times.
    return received.length === expected.length && timingSafeEqual(received, expected);
  });
  if (!matches) throw new InvalidSignatureError();
}

function readHeader(headers: WebhookRequest['headers']): string {
  if (headers instanceof Headers) return headers.get(HEADER) ?? '';
  const entry = Object.entries(headers).find(([name]) => name.toLowerCase() === HEADER);
  const value = entry?.[1];
  return (Array.isArray(value) ? value.join(',') : value) ?? '';
}
