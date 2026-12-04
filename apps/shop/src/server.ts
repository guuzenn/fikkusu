import { createApp } from './app.ts';
import { createShippingClient } from './clients/shipping.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db.ts';

const config = loadConfig();
const db = openDb(config.dbPath);
const shipping = createShippingClient({
  baseUrl: config.shippingApiUrl,
  timeoutMs: config.shippingTimeoutMs,
});

const server = createApp({ config, db, shipping }).listen(config.port, config.host, () => {
  console.log(
    `shop listening on http://${config.host}:${config.port} (env=${config.appEnv}, release=${config.release})`,
  );
});

function shutdown(): void {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
