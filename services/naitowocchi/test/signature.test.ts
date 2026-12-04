import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { secretsEqual, verifySentrySignature } from '../src/signature.ts';

const SECRET = 'sentry-client-secret';
const body = Buffer.from('{"action":"triggered"}');
const sign = (data: Buffer, secret = SECRET) =>
  createHmac('sha256', secret).update(data).digest('hex');

describe('verifySentrySignature', () => {
  it('accepts the HMAC-SHA256 of the raw body', () => {
    expect(verifySentrySignature(body, sign(body), SECRET)).toBe(true);
  });

  it('rejects a signature made with another secret', () => {
    expect(verifySentrySignature(body, sign(body, 'other'), SECRET)).toBe(false);
  });

  it('rejects a tampered body', () => {
    const tampered = Buffer.from('{"action":"triggered "}');
    expect(verifySentrySignature(tampered, sign(body), SECRET)).toBe(false);
  });

  it('rejects missing, short and non-hex signatures', () => {
    expect(verifySentrySignature(body, undefined, SECRET)).toBe(false);
    expect(verifySentrySignature(body, '', SECRET)).toBe(false);
    expect(verifySentrySignature(body, sign(body).slice(0, 32), SECRET)).toBe(false);
    expect(verifySentrySignature(body, 'z'.repeat(64), SECRET)).toBe(false);
  });

  it('refuses to verify anything when no secret is configured', () => {
    expect(verifySentrySignature(body, sign(body, ''), '')).toBe(false);
  });
});

describe('secretsEqual', () => {
  it('compares exactly', () => {
    expect(secretsEqual('abc', 'abc')).toBe(true);
    expect(secretsEqual('abd', 'abc')).toBe(false);
    expect(secretsEqual('ab', 'abc')).toBe(false);
    expect(secretsEqual(undefined, 'abc')).toBe(false);
    expect(secretsEqual('', '')).toBe(false);
  });
});
