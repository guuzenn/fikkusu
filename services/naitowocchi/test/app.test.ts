import { createHmac } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import type { Outcome } from '../src/pipeline.ts';
import { createTelegramNotifier, type TelegramApi } from '../src/telegram.ts';
import { eventAlertFixture, makePipeline } from './helpers.ts';

const SENTRY_SECRET = 'sentry-client-secret';
const TELEGRAM_SECRET = 'telegram-secret-token-123';
const OWNER_ID = 111;

function setup() {
  const pipe = makePipeline();
  const sent: { chatId: string; html: string }[] = [];
  const api: TelegramApi = {
    sendMessage: async (chatId, html) => {
      sent.push({ chatId, html });
    },
  };
  const outcomes: (Outcome | Error)[] = [];
  let notify: () => void = () => {};
  const app = createApp({
    release: 'b'.repeat(40),
    sentryClientSecret: SENTRY_SECRET,
    telegramWebhookSecret: TELEGRAM_SECRET,
    pipeline: { ...pipe.deps, notifier: createTelegramNotifier(api, '-100') },
    commands: {
      store: pipe.store,
      api,
      allowedUserIds: [String(OWNER_ID)],
      enabled: true,
      maxDispatchesPerHour: 3,
      now: pipe.clock.now,
    },
    onOutcome: (o) => {
      outcomes.push(o);
      notify();
    },
  });
  const nextOutcome = () =>
    new Promise<Outcome | Error>((resolve) => {
      notify = () => resolve(outcomes[outcomes.length - 1] as Outcome | Error);
    });
  return { ...pipe, app, sent, outcomes, nextOutcome };
}

function sentryPost(
  app: ReturnType<typeof setup>['app'],
  body: unknown,
  opts: { secret?: string; resource?: string } = {},
) {
  const raw = JSON.stringify(body);
  const signature = createHmac('sha256', opts.secret ?? SENTRY_SECRET)
    .update(raw)
    .digest('hex');
  return request(app)
    .post('/webhooks/sentry')
    .set('content-type', 'application/json')
    .set('sentry-hook-resource', opts.resource ?? 'event_alert')
    .set('sentry-hook-signature', signature)
    .send(raw);
}

describe('naitowocchi HTTP', () => {
  it('reports health with the release', async () => {
    const { app } = setup();
    expect((await request(app).get('/healthz').expect(200)).body).toEqual({
      status: 'ok',
      release: 'b'.repeat(40),
    });
  });

  it('accepts a signed Sentry alert and dispatches it in the background', async () => {
    const ctx = setup();
    const outcome = ctx.nextOutcome();
    await sentryPost(ctx.app, eventAlertFixture).expect(202);

    expect(await outcome).toEqual({ kind: 'dispatched' });
    expect(ctx.dispatcher.calls[0]).toMatchObject({
      issue_id: '6104512399',
      environment: 'staging',
      stacktrace: expect.stringMatching(
        /^at summarizeCart \(\/repo\/apps\/shop\/src\/services\/cart\.ts:88\)/,
      ),
    });
    expect(ctx.sent[0]?.html).toContain('Fix job started');
  });

  it('rejects unsigned or wrongly signed webhooks without touching state', async () => {
    const ctx = setup();
    await sentryPost(ctx.app, eventAlertFixture, { secret: 'wrong' }).expect(401);
    await request(ctx.app)
      .post('/webhooks/sentry')
      .set('content-type', 'application/json')
      .set('sentry-hook-resource', 'event_alert')
      .send(JSON.stringify(eventAlertFixture))
      .expect(401);
    expect(ctx.store.recentIssues(10)).toHaveLength(0);
  });

  it('acknowledges resources it does not act on', async () => {
    const { app } = setup();
    const res = await sentryPost(
      app,
      { action: 'created', data: {} },
      { resource: 'installation' },
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ignored' });
  });

  it('rejects signed but malformed JSON', async () => {
    const { app } = setup();
    const raw = '{not json';
    const signature = createHmac('sha256', SENTRY_SECRET).update(raw).digest('hex');
    await request(app)
      .post('/webhooks/sentry')
      .set('content-type', 'application/json')
      .set('sentry-hook-signature', signature)
      .send(raw)
      .expect(400);
  });

  it('exposes nothing else', async () => {
    const { app } = setup();
    await request(app).get('/').expect(404);
    await request(app).get('/issues').expect(404);
    await request(app).get('/webhooks/sentry').expect(404);
  });

  describe('Telegram commands', () => {
    const update = (text: string, userId = OWNER_ID) => ({
      update_id: 1,
      message: { text, chat: { id: -100 }, from: { id: userId } },
    });
    const telegramPost = (
      app: ReturnType<typeof setup>['app'],
      body: object,
      secret = TELEGRAM_SECRET,
    ) =>
      request(app)
        .post('/telegram/webhook')
        .set('x-telegram-bot-api-secret-token', secret)
        .send(body);

    it('requires the webhook secret token', async () => {
      const ctx = setup();
      await telegramPost(ctx.app, update('/pause'), 'wrong-secret-token-xx').expect(401);
      await request(ctx.app).post('/telegram/webhook').send(update('/pause')).expect(401);
      expect(ctx.store.isPaused()).toBe(false);
    });

    it('lets an allow-listed user pause and resume, and audits it', async () => {
      const ctx = setup();
      await telegramPost(ctx.app, update('/pause')).expect(200);
      expect(ctx.store.isPaused()).toBe(true);
      expect(ctx.sent.at(-1)?.html).toContain('Paused');

      await telegramPost(ctx.app, update('/resume@fikkusu_bot')).expect(200);
      expect(ctx.store.isPaused()).toBe(false);
      expect(ctx.store.auditLog().map((a) => [a.actor, a.action])).toEqual([
        ['telegram:111', 'pause'],
        ['telegram:111', 'resume'],
      ]);
    });

    it('refuses commands from users who are not allow-listed', async () => {
      const ctx = setup();
      await telegramPost(ctx.app, update('/pause', 999)).expect(200);
      expect(ctx.store.isPaused()).toBe(false);
      expect(ctx.sent.at(-1)?.html).toContain('not on the allowlist');
      expect(ctx.store.auditLog()).toMatchObject([{ actor: 'telegram:999', action: 'denied' }]);
    });

    it('pausing really stops dispatches', async () => {
      const ctx = setup();
      await telegramPost(ctx.app, update('/pause')).expect(200);
      const outcome = ctx.nextOutcome();
      await sentryPost(ctx.app, eventAlertFixture).expect(202);
      expect(await outcome).toEqual({ kind: 'held', status: 'paused' });
      expect(ctx.dispatcher.calls).toHaveLength(0);
    });

    it('reports status', async () => {
      const ctx = setup();
      const outcome = ctx.nextOutcome();
      await sentryPost(ctx.app, eventAlertFixture).expect(202);
      await outcome;
      await telegramPost(ctx.app, update('/status')).expect(200);
      const text = ctx.sent.at(-1)?.html ?? '';
      expect(text).toContain('State: <b>active</b>');
      expect(text).toContain('Dispatches in the last hour: 1/3');
      expect(text).toContain('[code-bug, dispatched]');
    });

    it('ignores non-command messages', async () => {
      const ctx = setup();
      await telegramPost(ctx.app, update('hello')).expect(200);
      expect(ctx.sent).toHaveLength(0);
    });
  });
});
