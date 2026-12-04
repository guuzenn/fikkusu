export interface Config {
  host: string;
  port: number;
  dbPath: string;
  release: string;
  /** Kill switch. Anything other than "true" disables dispatching. */
  enabled: boolean;
  maxDispatchesPerHour: number;
  environments: string[];
  sentryClientSecret: string;
  githubRepo: string;
  githubToken: string;
  telegramBotToken: string;
  telegramChatId: string;
  telegramWebhookSecret: string;
  telegramAllowedUserIds: string[];
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`${name} must be set`);
  return value;
}

function list(value: string | undefined, fallback: string[]): string[] {
  if (!value) return fallback;
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const max = Number(env.MAX_DISPATCHES_PER_HOUR ?? '3');
  if (!Number.isInteger(max) || max < 0) {
    throw new Error('MAX_DISPATCHES_PER_HOUR must be a non-negative integer');
  }
  const githubRepo = env.GITHUB_REPO ?? 'guuzenn/fikkusu';
  if (!/^[\w.-]+\/[\w.-]+$/.test(githubRepo)) throw new Error('GITHUB_REPO must be "owner/name"');

  const telegramBotToken = env.TELEGRAM_BOT_TOKEN ?? '';
  const telegramWebhookSecret = env.TELEGRAM_WEBHOOK_SECRET ?? '';
  if (telegramBotToken && telegramWebhookSecret.length < 16) {
    throw new Error('TELEGRAM_WEBHOOK_SECRET must be at least 16 characters when the bot is on');
  }

  return {
    host: env.HOST ?? '127.0.0.1',
    port: Number(env.PORT ?? '4200'),
    dbPath: env.DB_PATH ?? './data/naitowocchi.sqlite',
    release: env.RELEASE ?? 'dev',
    enabled: env.NAITOWOCCHI_ENABLED === 'true',
    maxDispatchesPerHour: max,
    environments: list(env.SENTRY_ENVIRONMENTS, ['prod', 'staging']),
    sentryClientSecret: required(env, 'SENTRY_CLIENT_SECRET'),
    githubRepo,
    githubToken: env.GITHUB_TOKEN ?? '',
    telegramBotToken,
    telegramChatId: env.TELEGRAM_CHAT_ID ?? '',
    telegramWebhookSecret,
    telegramAllowedUserIds: list(env.TELEGRAM_ALLOWED_USER_IDS, []),
  };
}
