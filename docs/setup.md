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

## Phase 2: deploy pipeline

Nothing deploys until step 7, so the steps can be done in any order before that.

**On GitHub**

1. Create the `staging` branch from `main` (done by Claude when this phase was pushed).
2. Settings → Environments: create `staging` and `production`. On `production`, restrict
   _Deployment branches_ to `staging` and `main`.
3. After the first `deploy-staging` run has pushed an image, open Packages →
   `fikkusu-shop` → Package settings and set visibility to **Public**, so the VPS can pull
   without a registry token. (The image holds no secrets; env files stay on the VPS.)

**On your laptop**

4. Make a dedicated deploy key (no passphrase, used only by GitHub Actions):

   ```powershell
   ssh-keygen -t ed25519 -N '""' -C fikkusu-deployer -f $HOME\.ssh\fikkusu_deployer
   ```

**On the VPS** (as root, from a clone of this repo)

5. Install the deployer user, scripts and sudoers rule. This does not touch Nginx or Valrify:

   ```bash
   git clone https://github.com/guuzenn/fikkusu.git /root/fikkusu-src
   sudo bash /root/fikkusu-src/infra/install.sh /path/to/fikkusu_deployer.pub
   ```

   Fill in `SENTRY_DSN` (and optionally `DEBUG_TOKEN`) in `/opt/fikkusu/env/shop-*.env`.
   To update the scripts later: `git pull` in `/root/fikkusu-src` and re-run `install.sh`.
   CI never copies scripts to the VPS, so a compromised workflow cannot change what runs as root.

6. Check the key is locked down. From your laptop:

   ```powershell
   ssh -i $HOME\.ssh\fikkusu_deployer deployer@<vps> whoami
   ```

   It must print the "allowed commands" message, not `deployer`.

**Back on GitHub**

7. Secrets (both environments, or repository-level): `DEPLOY_HOST`, `DEPLOY_SSH_KEY` (the
   private key), `DEPLOY_KNOWN_HOSTS` (output of `ssh-keyscan -t ed25519 <vps>`, checked
   against the fingerprint shown on the VPS console). Variables: `STAGING_URL`, `PROD_URL`, and
   finally `DEPLOY_ENABLED=true`.

**Nginx** (after the VPS checklist is in): Claude prepares the server blocks from
[`infra/nginx/fikkusu.conf.example`](../infra/nginx/fikkusu.conf.example) against the real
`nginx -T` output and shows the diff before anything is installed.

**Acceptance checks**

- Push to `staging` → `deploy-staging` goes green, and `curl 127.0.0.1:4101/healthz` on the VPS
  shows the new SHA.
- Actions → `deploy-prod` → Run workflow with that SHA → prod shows it on port 4100.
- Actions → `rollback` → prod → goes back to the previous SHA.
- Valrify still answers on `127.0.0.1:3000` and `:3001` throughout.

## Phase 3: naitowocchi (Sentry webhook, triage, Telegram)

All values go in `/opt/fikkusu/env/naitowocchi.env` on the VPS (created by `install.sh`).
`NAITOWOCCHI_ENABLED` stays `false` until you have watched a few events get triaged.

**Telegram bot**

1. Talk to [@BotFather](https://t.me/BotFather) → `/newbot` → copy the token into
   `TELEGRAM_BOT_TOKEN`.
2. Send any message to the bot, then open
   `https://api.telegram.org/bot<token>/getUpdates` and copy `message.chat.id` into
   `TELEGRAM_CHAT_ID` and `message.from.id` into `TELEGRAM_ALLOWED_USER_IDS`.
3. Once `hooks.<domain>` is live, register the webhook (the secret is already in the env file):

   ```bash
   source /opt/fikkusu/env/naitowocchi.env
   curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
     -d url=https://hooks.<domain>/telegram/webhook \
     -d secret_token="$TELEGRAM_WEBHOOK_SECRET" \
     -d 'allowed_updates=["message","callback_query"]'
   ```

**GitHub token for dispatch**

4. Create a fine-grained personal access token: only the `guuzenn/fikkusu` repository,
   permission **Contents: Read and write** (the minimum GitHub accepts for
   `repository_dispatch`), expiry 90 days. Put it in `GITHUB_TOKEN`.
   That permission could also push branches, so protect `main` and `staging` (Phase 5) so it
   cannot push to them directly.

**Sentry integration**

5. Sentry → Settings → Developer Settings → **Custom Integration → Internal Integration**:
   - Name `fikkusu`, Webhook URL `https://hooks.<domain>/webhooks/sentry`
   - Turn on **Alert Rule Action**
   - Permissions: Issue & Event **Read** only (no write)
   - Save, then copy the **Client Secret** into `SENTRY_CLIENT_SECRET`.
6. Project `shop` → Alerts → Create alert → Issues: _"A new issue is created"_ →
   action _"Send a notification via fikkusu"_. This sends the full event with the stack trace
   on the free plan. (The `error` webhook carries the same data but needs a Business plan;
   naitowocchi accepts both.)

**Deploy and check**

7. Push to `main` → `deploy-naitowocchi` builds and deploys it. On the VPS:
   `curl 127.0.0.1:4200/healthz`.
8. In Telegram send `/status`, then `/pause` and `/resume`.
9. Trigger errors on staging and watch Telegram:
   - `curl -H "x-debug-token: …" https://staging.shop.<domain>/__debug/boom` → classified as
     **code-bug** (with `NAITOWOCCHI_ENABLED=false` it says "held: kill switch").
   - Set `FAKE_SHIPPING_MODE=error` in `shop-staging.env`, redeploy staging, check out → **infra**,
     no dispatch.

## Phase 4: agent fix workflow

None of this needs the VPS.

**Anthropic key**

1. In the [Claude Console](https://console.anthropic.com), create a separate workspace for
   fikkusu with a monthly spend limit (e.g. $20), and an API key in that workspace. The limit
   is the hard stop; the workflow also caps each run with `--max-budget-usd`.
2. GitHub → Settings → Environments → create **`agent`** with secret `ANTHROPIC_API_KEY`.
   Nothing else goes in this environment.

**GitHub App for opening PRs**

3. Settings (your account) → Developer settings → GitHub Apps → New: name `fikkusu-bot`,
   no webhook, permissions **Contents: Read & write**, **Pull requests: Read & write**,
   **Issues: Read & write**. Leave **Workflows** at _No access_, so the bot can never push a
   change to `.github/workflows`. Install it on `guuzenn/fikkusu` only.
4. Generate a private key. Create environment **`publish`** with secret
   `FIKKUSU_BOT_PRIVATE_KEY` (the whole `.pem`), and add repository variable
   `FIKKUSU_BOT_APP_ID`.

**Optional repository variables**

| Variable               | Default             | Meaning                        |
| ---------------------- | ------------------- | ------------------------------ |
| `AGENT_MODEL`          | `claude-sonnet-5-5` | Model for the fix agent        |
| `AGENT_MAX_BUDGET_USD` | `2`                 | Spend cap per run              |
| `CLAUDE_CODE_VERSION`  | `2.1.195`           | Pinned Claude Code CLI version |

**Try it by hand**

5. Put a bug on `staging` (for example, in `apps/shop/src/lib/discount.ts` change
   `Math.min(amount, discount.maxDiscount)` to `Math.max(...)`), then Actions → `agent-fix` →
   Run workflow with a payload like:

   ```json
   {
     "issue_id": "manual-1",
     "title": "Discount larger than the cap",
     "exception": "AssertionError: HEMAT10 took Rp 475.000 off a Rp 4.750.000 order; the cap is Rp 150.000",
     "stacktrace": "at applyDiscount (/repo/apps/shop/src/lib/discount.ts:51)",
     "environment": "staging"
   }
   ```

6. Expect a PR `fikkusu/issue-manual-1 → staging` labelled `fikkusu`, with a new test, the fix,
   the agent's root cause, confidence and cost. If the agent escalates instead, an issue
   labelled `needs-human` is opened. Each run keeps its prompt, patch, report and Claude Code
   result as the `fikkusu-fix` artifact for 30 days.

## Running the shop locally

```sh
pnpm --filter shop dev          # http://127.0.0.1:4100
FAKE_SHIPPING_MODE=error pnpm --filter shop dev   # simulate the delivery API returning 500
FAKE_SHIPPING_MODE=slow pnpm --filter shop dev    # simulate a timeout
```

Demo discount codes: `HEMAT10` (10%, min Rp 500.000, max Rp 150.000), `POTONG50K`
(Rp 50.000 off, min Rp 300.000), `RANKUP25` (25%, min Rp 2.000.000, valid until 31 Dec 2027),
`LEBARAN20` (expired).
