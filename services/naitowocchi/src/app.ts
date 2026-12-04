// HTTP surface. Only three routes exist, and both webhooks authenticate the caller:
//   GET  /healthz            liveness + release, for deploy.sh
//   POST /webhooks/sentry    HMAC-signed by Sentry
//   POST /telegram/webhook   carries Telegram's secret token header
import express, { type ErrorRequestHandler } from 'express';
import { handleSentryEvent, type Outcome, type PipelineDeps } from './pipeline.ts';
import { parseSentryWebhook } from './sentry-event.ts';
import { secretsEqual, verifySentrySignature } from './signature.ts';
import { handleTelegramUpdate, type CommandDeps } from './telegram.ts';

export interface AppDeps {
  release: string;
  sentryClientSecret: string;
  telegramWebhookSecret: string;
  pipeline: PipelineDeps;
  commands: CommandDeps;
  /** Called with each background pipeline result. Tests use it to wait for processing. */
  onOutcome?: (outcome: Outcome | Error) => void;
}

export function createApp(deps: AppDeps): express.Express {
  const app = express();
  app.disable('x-powered-by');

  app.get('/healthz', (_req, res) => {
    deps.pipeline.store.isPaused();
    res.json({ status: 'ok', release: deps.release });
  });

  app.post('/webhooks/sentry', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!verifySentrySignature(raw, req.get('sentry-hook-signature'), deps.sentryClientSecret)) {
      res.status(401).json({ error: 'invalid signature' });
      return;
    }

    let body: unknown;
    try {
      body = JSON.parse(raw.toString('utf8'));
    } catch {
      res.status(400).json({ error: 'invalid json' });
      return;
    }

    const event = parseSentryWebhook(req.get('sentry-hook-resource'), body);
    if (!event) {
      res.status(200).json({ status: 'ignored' });
      return;
    }

    // Sentry gives up after about a second, so answer first and do the slow part after.
    res.status(202).json({ status: 'accepted' });
    handleSentryEvent(deps.pipeline, event).then(
      (outcome) => {
        console.log(`sentry issue ${event.issueId}: ${outcome.kind}`);
        deps.onOutcome?.(outcome);
      },
      (err: unknown) => {
        console.error(`sentry issue ${event.issueId} failed:`, err);
        deps.onOutcome?.(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });

  app.post('/telegram/webhook', express.json({ limit: '64kb' }), async (req, res) => {
    if (
      !deps.telegramWebhookSecret ||
      !secretsEqual(req.get('x-telegram-bot-api-secret-token'), deps.telegramWebhookSecret)
    ) {
      res.status(401).end();
      return;
    }
    await handleTelegramUpdate(deps.commands, req.body ?? {});
    res.status(200).end();
  });

  app.use((_req, res) => {
    res.status(404).json({ error: 'not found' });
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    console.error(err);
    const status = typeof err?.status === 'number' && err.status < 500 ? err.status : 500;
    res.status(status).json({ error: status === 500 ? 'internal error' : 'bad request' });
  };
  app.use(onError);

  return app;
}
