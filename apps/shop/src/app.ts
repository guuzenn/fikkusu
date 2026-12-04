import { join } from 'node:path';
import * as Sentry from '@sentry/node';
import cookieParser from 'cookie-parser';
import express, { type ErrorRequestHandler } from 'express';
import { ShippingError, type ShippingClient } from './clients/shipping.ts';
import type { Config } from './config.ts';
import { DISCOUNT_CODES } from './data/seed.ts';
import type { Db } from './db.ts';
import { formatDateTime } from './lib/date.ts';
import type { DiscountCode } from './lib/discount.ts';
import { formatRupiah } from './lib/money.ts';
import { fakeShippingRouter } from './routes/fake-shipping.ts';
import { shopRouter } from './routes/shop.ts';

export interface AppDeps {
  config: Pick<Config, 'appEnv' | 'cookieSecret' | 'release' | 'fakeShippingMode' | 'debugToken'>;
  db: Db;
  shipping: ShippingClient;
  discountCodes?: readonly DiscountCode[];
  now?: () => Date;
}

export function createApp(deps: AppDeps): express.Express {
  const { config, db } = deps;
  const app = express();

  app.set('view engine', 'ejs');
  app.set('views', join(import.meta.dirname, 'views'));
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  app.locals.formatRupiah = formatRupiah;
  app.locals.formatDateTime = formatDateTime;
  app.locals.appEnv = config.appEnv;

  app.use(express.urlencoded({ extended: false, limit: '10kb' }));
  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser(config.cookieSecret));

  app.get('/healthz', (_req, res) => {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ok', release: config.release, environment: config.appEnv });
  });

  if (config.fakeShippingMode !== 'off') {
    app.use('/_fake/shipping', fakeShippingRouter(config.fakeShippingMode));
  }

  if (config.debugToken) {
    // Throws on purpose so we can see an event land in Sentry with the right release/env.
    app.get('/__debug/boom', (req, res, next) => {
      if (req.get('x-debug-token') !== config.debugToken) return next();
      throw new Error('Intentional test error from /__debug/boom');
    });
  }

  app.use(
    shopRouter({
      db,
      shipping: deps.shipping,
      discountCodes: deps.discountCodes ?? DISCOUNT_CODES,
      secureCookies: config.appEnv === 'prod' || config.appEnv === 'staging',
      now: deps.now,
    }),
  );

  app.use((_req, res) => {
    res.status(404).render('error', { title: 'Not found', message: 'That page does not exist.' });
  });

  // Reports 5xx errors to Sentry (no-op when Sentry is not initialised), then our handler renders.
  Sentry.setupExpressErrorHandler(app);

  const renderError: ErrorRequestHandler = (err, _req, res, _next) => {
    const upstream = err instanceof ShippingError;
    if (!upstream) console.error(err);
    res.status(upstream ? 503 : 500).render('error', {
      title: upstream ? 'Delivery service unavailable' : 'Something went wrong',
      message: upstream
        ? 'We could not get a delivery quote right now. Your cart is saved, please try again shortly.'
        : 'An unexpected error occurred. It has been reported.',
    });
  };
  app.use(renderError);

  return app;
}
