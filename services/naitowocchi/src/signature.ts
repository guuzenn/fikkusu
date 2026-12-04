import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Sentry signs every integration webhook with HMAC-SHA256 over the raw request body, keyed
 * with the integration's client secret, and sends the hex digest in `Sentry-Hook-Signature`.
 */
export function verifySentrySignature(
  rawBody: Buffer,
  signature: string | undefined,
  clientSecret: string,
): boolean {
  if (!signature || !clientSecret) return false;
  const expected = createHmac('sha256', clientSecret).update(rawBody).digest();
  let given: Buffer;
  try {
    given = Buffer.from(signature, 'hex');
  } catch {
    return false;
  }
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Constant-time comparison for shared secrets such as Telegram's webhook secret token. */
export function secretsEqual(given: string | undefined, expected: string): boolean {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
