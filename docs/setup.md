# Setup checklist (steps the owner runs)

Each phase appends its steps here.

## Phase 0

- [x] Create the GitHub repo `fikkusu` (public) and push `main`.
- [ ] Run the inspection checklist in [`vps-notes.md`](vps-notes.md) on the VPS and paste the
      output back.

## Phase 1: shop + Sentry

1. Create a free account at [sentry.io](https://sentry.io) (Sentry cloud, not self-hosted).
2. Create a project: platform **Node.js** → **Express**, name it `shop`.
3. Copy the DSN from _Project Settings → Client Keys (DSN)_.
4. Check the shop reports errors with the right release and environment:

   ```sh
   cd apps/shop
   SENTRY_DSN=<dsn> SENTRY_RELEASE=local-test APP_ENV=staging \
     COOKIE_SECRET=local-check-secret-123 DEBUG_TOKEN=boom pnpm start
   # in another terminal
   curl -H 'x-debug-token: boom' http://127.0.0.1:4100/__debug/boom
   ```

5. In Sentry, open the new issue _"Intentional test error from /\_\_debug/boom"_ and confirm the
   tags show `release: local-test` and `environment: staging`.

The DSN only allows sending events, so it is not a secret in the strict sense, but keep it in
`.env` anyway so staging and prod can use different projects later.

## Running the shop locally

```sh
pnpm --filter shop dev          # http://127.0.0.1:4100
FAKE_SHIPPING_MODE=error pnpm --filter shop dev   # simulate the delivery API returning 500
FAKE_SHIPPING_MODE=slow pnpm --filter shop dev    # simulate a timeout
```

Demo discount codes: `HEMAT10` (10%, min Rp 500.000, max Rp 150.000), `POTONG50K`
(Rp 50.000 off, min Rp 300.000), `RANKUP25` (25%, min Rp 2.000.000, valid until 31 Dec 2027),
`LEBARAN20` (expired).
