import { describe, expect, it } from 'vitest';
import { buildDispatchPayload, createGitHubDispatcher, DispatchError } from '../src/dispatch.ts';
import { APP_FRAME, makeEvent } from './helpers.ts';

describe('buildDispatchPayload', () => {
  it('keeps in-app frames only, where the error was thrown first', () => {
    const payload = buildDispatchPayload(
      makeEvent({
        frames: [
          { filename: 'src/routes/shop.ts', function: 'handler', lineno: 10, inApp: true },
          { filename: 'node_modules/express/router.js', function: 'next', lineno: 1, inApp: false },
          APP_FRAME,
        ],
      }),
    );
    expect(payload.stacktrace).toBe(
      'at applyDiscount (/repo/apps/shop/src/lib/discount.ts:52)\nat handler (src/routes/shop.ts:10)',
    );
  });

  it('stays within repository_dispatch limits', () => {
    const frames = Array.from({ length: 40 }, (_, i) => ({ ...APP_FRAME, lineno: i }));
    const payload = buildDispatchPayload(
      makeEvent({ frames, title: 'x'.repeat(1_000), exceptionValue: 'y'.repeat(5_000) }),
    );
    expect(Object.keys(payload).length).toBeLessThanOrEqual(10);
    expect(payload.stacktrace.split('\n')).toHaveLength(15);
    expect(payload.title.length).toBeLessThanOrEqual(200);
    expect(payload.exception.length).toBeLessThanOrEqual(500);
  });
});

describe('createGitHubDispatcher', () => {
  it('posts a sentry-issue repository_dispatch', async () => {
    let request: { url: string; init: RequestInit } | undefined;
    const dispatcher = createGitHubDispatcher({
      repo: 'guuzenn/fikkusu',
      token: 'ghp_test',
      fetchImpl: async (url, init) => {
        request = { url: String(url), init: init ?? {} };
        return new Response(null, { status: 204 });
      },
    });
    const payload = buildDispatchPayload(makeEvent());
    await dispatcher.dispatch(payload);

    expect(request?.url).toBe('https://api.github.com/repos/guuzenn/fikkusu/dispatches');
    expect(request?.init.headers).toMatchObject({ authorization: 'Bearer ghp_test' });
    expect(JSON.parse(String(request?.init.body))).toEqual({
      event_type: 'sentry-issue',
      client_payload: payload,
    });
  });

  it('throws DispatchError on anything but 204', async () => {
    const dispatcher = createGitHubDispatcher({
      repo: 'guuzenn/fikkusu',
      token: 'bad',
      fetchImpl: async () => new Response('Bad credentials', { status: 401 }),
    });
    const error = await dispatcher.dispatch(buildDispatchPayload(makeEvent())).catch((e) => e);
    expect(error).toBeInstanceOf(DispatchError);
    expect(error).toMatchObject({
      status: 401,
      message: 'GitHub dispatch failed with 401: Bad credentials',
    });
  });
});
