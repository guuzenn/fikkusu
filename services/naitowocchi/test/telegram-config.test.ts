import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import {
  createTelegramApi,
  createTelegramNotifier,
  escapeHtml,
  formatNotification,
} from '../src/telegram.ts';
import { makeEvent } from './helpers.ts';

describe('formatNotification', () => {
  const event = makeEvent({ title: 'Error: <script>alert(1)</script> & co' });

  it('escapes HTML from error titles', () => {
    const text = formatNotification({
      type: 'dispatched',
      event,
      triage: { classification: 'code-bug', reason: 'thrown in app code at a.ts:1' },
    });
    expect(text).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; co');
    expect(text).not.toContain('<script>');
    expect(text).toContain(`staging @ ${'a'.repeat(7)}`);
  });

  it('says why nothing was started', () => {
    expect(
      formatNotification({
        type: 'triaged',
        event,
        triage: { classification: 'infra', reason: 'network failure (ECONNRESET)' },
      }),
    ).toMatch(/^🌩 Infra issue, no fix job started[\s\S]*ECONNRESET/);
    expect(formatNotification({ type: 'held', event, reason: 'disabled' })).toContain(
      'kill switch',
    );
    expect(formatNotification({ type: 'held', event, reason: 'paused' })).toContain('/resume');
    expect(formatNotification({ type: 'held', event, reason: 'rate-limited' })).toContain(
      'Hourly dispatch limit',
    );
    expect(formatNotification({ type: 'dispatch-failed', event, error: '401 <bad>' })).toContain(
      '401 &lt;bad&gt;',
    );
  });

  it('escapes the basics', () => {
    expect(escapeHtml('a < b && c > d')).toBe('a &lt; b &amp;&amp; c &gt; d');
  });
});

describe('Telegram API and notifier', () => {
  it('sends HTML messages through the Bot API', async () => {
    let call: { url: string; body: unknown } | undefined;
    const api = createTelegramApi('123:abc', async (url, init) => {
      call = { url: String(url), body: JSON.parse(String(init?.body)) };
      return Response.json({ ok: true });
    });
    await api.sendMessage('-100', '<b>hi</b>');
    expect(call?.url).toBe('https://api.telegram.org/bot123:abc/sendMessage');
    expect(call?.body).toMatchObject({ chat_id: '-100', text: '<b>hi</b>', parse_mode: 'HTML' });
  });

  it('never lets a Telegram outage break the pipeline', async () => {
    const api = createTelegramApi('t', async () => new Response('', { status: 502 }));
    const notifier = createTelegramNotifier(api, '-100');
    await expect(
      notifier.notify({ type: 'held', event: makeEvent(), reason: 'paused' }),
    ).resolves.toBeUndefined();
  });

  it('is a no-op without a bot configured', async () => {
    await expect(
      createTelegramNotifier(null, '').notify({
        type: 'held',
        event: makeEvent(),
        reason: 'paused',
      }),
    ).resolves.toBeUndefined();
  });
});

describe('loadConfig', () => {
  const base = { SENTRY_CLIENT_SECRET: 's' };

  it('has safe defaults: dispatching is off unless explicitly enabled', () => {
    expect(loadConfig(base)).toMatchObject({
      enabled: false,
      maxDispatchesPerHour: 3,
      environments: ['prod', 'staging'],
      githubRepo: 'guuzenn/fikkusu',
      port: 4200,
    });
    expect(loadConfig({ ...base, NAITOWOCCHI_ENABLED: 'true' }).enabled).toBe(true);
    expect(loadConfig({ ...base, NAITOWOCCHI_ENABLED: 'yes' }).enabled).toBe(false);
  });

  it('parses lists', () => {
    expect(
      loadConfig({ ...base, TELEGRAM_ALLOWED_USER_IDS: ' 1, 2 ,,', SENTRY_ENVIRONMENTS: 'prod' }),
    ).toMatchObject({ telegramAllowedUserIds: ['1', '2'], environments: ['prod'] });
  });

  it('refuses unsafe or broken settings', () => {
    expect(() => loadConfig({})).toThrow('SENTRY_CLIENT_SECRET must be set');
    expect(() => loadConfig({ ...base, MAX_DISPATCHES_PER_HOUR: '-1' })).toThrow();
    expect(() => loadConfig({ ...base, GITHUB_REPO: 'not a repo' })).toThrow();
    expect(() =>
      loadConfig({ ...base, TELEGRAM_BOT_TOKEN: 'x', TELEGRAM_WEBHOOK_SECRET: 'short' }),
    ).toThrow('TELEGRAM_WEBHOOK_SECRET');
  });
});
