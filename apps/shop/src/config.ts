export type AppEnv = 'development' | 'test' | 'staging' | 'prod';
export type FakeShippingMode = 'ok' | 'slow' | 'error' | 'off';

export interface Config {
  appEnv: AppEnv;
  host: string;
  port: number;
  dbPath: string;
  cookieSecret: string;
  release: string;
  shippingApiUrl: string;
  shippingTimeoutMs: number;
  /** Behaviour of the built-in fake shipping API at /_fake/shipping. */
  fakeShippingMode: FakeShippingMode;
  /** Enables GET /__debug/boom when set; callers must send it in x-debug-token. */
  debugToken: string | undefined;
}

const APP_ENVS: readonly AppEnv[] = ['development', 'test', 'staging', 'prod'];
const FAKE_MODES: readonly FakeShippingMode[] = ['ok', 'slow', 'error', 'off'];

function oneOf<T extends string>(name: string, value: string, allowed: readonly T[]): T {
  if (!(allowed as readonly string[]).includes(value)) {
    throw new Error(`${name} must be one of ${allowed.join(', ')}; got "${value}"`);
  }
  return value as T;
}

function positiveInt(name: string, value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} must be a positive integer`);
  return n;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const appEnv = oneOf('APP_ENV', env.APP_ENV ?? 'development', APP_ENVS);
  const port = positiveInt('PORT', env.PORT ?? '4100');
  const deployed = appEnv === 'prod' || appEnv === 'staging';

  const cookieSecret = env.COOKIE_SECRET ?? (deployed ? '' : 'dev-only-cookie-secret');
  if (cookieSecret.length < 16) {
    throw new Error('COOKIE_SECRET must be set to at least 16 characters');
  }

  return {
    appEnv,
    host: env.HOST ?? '127.0.0.1',
    port,
    dbPath: env.DB_PATH ?? './data/shop.sqlite',
    cookieSecret,
    release: env.SENTRY_RELEASE ?? 'dev',
    shippingApiUrl: env.SHIPPING_API_URL ?? `http://127.0.0.1:${port}/_fake/shipping`,
    shippingTimeoutMs: positiveInt('SHIPPING_TIMEOUT_MS', env.SHIPPING_TIMEOUT_MS ?? '2000'),
    fakeShippingMode: oneOf('FAKE_SHIPPING_MODE', env.FAKE_SHIPPING_MODE ?? 'ok', FAKE_MODES),
    debugToken: env.DEBUG_TOKEN || undefined,
  };
}
