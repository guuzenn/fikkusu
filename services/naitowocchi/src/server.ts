import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createGitHubDispatcher, DispatchError, type Dispatcher } from './dispatch.ts';
import { Store } from './store.ts';
import { createTelegramApi, createTelegramNotifier } from './telegram.ts';

const config = loadConfig();
const store = new Store(config.dbPath);
const now = () => new Date();
const telegram = config.telegramBotToken ? createTelegramApi(config.telegramBotToken) : null;

const dispatcher: Dispatcher = config.githubToken
  ? createGitHubDispatcher({ repo: config.githubRepo, token: config.githubToken })
  : {
      dispatch: async () => {
        throw new DispatchError('GITHUB_TOKEN is not set');
      },
    };

const app = createApp({
  release: config.release,
  sentryClientSecret: config.sentryClientSecret,
  telegramWebhookSecret: config.telegramWebhookSecret,
  pipeline: {
    store,
    dispatcher,
    notifier: createTelegramNotifier(telegram, config.telegramChatId),
    enabled: config.enabled,
    maxDispatchesPerHour: config.maxDispatchesPerHour,
    environments: config.environments,
    now,
  },
  commands: {
    store,
    api: telegram,
    allowedUserIds: config.telegramAllowedUserIds,
    enabled: config.enabled,
    maxDispatchesPerHour: config.maxDispatchesPerHour,
    now,
  },
});

const server = app.listen(config.port, config.host, () => {
  console.log(
    `naitowocchi listening on http://${config.host}:${config.port} ` +
      `(release=${config.release}, enabled=${config.enabled}, paused=${store.isPaused()})`,
  );
});

function shutdown(): void {
  server.close(() => {
    store.close();
    process.exit(0);
  });
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
