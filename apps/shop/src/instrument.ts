// Loaded with `node --import` so Sentry can instrument Express before it is imported.
import * as Sentry from '@sentry/node';

const dsn = process.env.SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    // Commit SHA of the running image, so Nightwatch can tell which release an event came from.
    release: process.env.SENTRY_RELEASE,
    environment: process.env.APP_ENV ?? 'development',
    tracesSampleRate: 0,
  });
}
