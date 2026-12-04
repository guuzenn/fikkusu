import { describe, expect, it } from 'vitest';
import { ShippingError, createShippingClient } from '../src/clients/shipping.ts';

const REQUEST = { itemCount: 1, subtotal: 125_000 };

function clientWith(fetchImpl: typeof fetch, timeoutMs = 1_000) {
  return createShippingClient({ baseUrl: 'http://shipping.test/', timeoutMs, fetchImpl });
}

describe('shipping client', () => {
  it('returns the quote and posts to /quote', async () => {
    let calledUrl = '';
    const client = clientWith(async (url) => {
      calledUrl = String(url);
      return Response.json({ fee: 5_000, etaMinutes: 30, service: 'Instant handover' });
    });
    await expect(client.quote(REQUEST)).resolves.toEqual({
      fee: 5_000,
      etaMinutes: 30,
      service: 'Instant handover',
    });
    expect(calledUrl).toBe('http://shipping.test/quote');
  });

  it('wraps upstream 5xx in ShippingError', async () => {
    const client = clientWith(async () => new Response('boom', { status: 502 }));
    const error = await client.quote(REQUEST).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ShippingError);
    expect(error).toMatchObject({ upstreamStatus: 502, message: 'Shipping API responded 502' });
  });

  it('wraps network errors such as ECONNRESET', async () => {
    const client = clientWith(async () => {
      throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
    });
    await expect(client.quote(REQUEST)).rejects.toThrow(
      'Shipping API request failed: read ECONNRESET',
    );
  });

  it('times out slow upstreams', async () => {
    const client = clientWith(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
      20,
    );
    await expect(client.quote(REQUEST)).rejects.toThrow('timed out after 20ms');
  });

  it('rejects malformed quotes', async () => {
    const client = clientWith(async () => Response.json({ fee: 'free' }));
    await expect(client.quote(REQUEST)).rejects.toThrow('malformed quote');
  });
});
