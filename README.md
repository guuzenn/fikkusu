# fikkusu

> フィックス — "fix", said the Japanese way.

Production errors become a PR with a fix and a regression test, pass policy checks, land on
staging, and wait for one click to ship to prod.

**Status:** Phase 3 (Sentry webhook + triage). See [`docs/brief.md`](docs/brief.md) for the full plan.

The victim app is **Rank Market**, a demo store for game accounts and top-up vouchers. Nothing
in it is for sale. It exists to produce realistic bugs: Rupiah money maths, percentage and fixed
discount codes, Asia/Jakarta dates, one-of-a-kind stock, and a flaky third-party delivery API.

## Layout

| Path                   | What it is                                                                |
| ---------------------- | ------------------------------------------------------------------------- |
| `apps/shop`            | The "victim" app that errors get reported from                            |
| `services/naitowocchi` | ナイトウォッチ ("night watch"): Sentry webhook, triage, Telegram approval |
| `eval/`                | Bug injector and eval runner                                              |
| `policy/`              | Automerge rules for agent PRs                                             |
| `infra/`               | Docker Compose, deploy and rollback scripts                               |

## Develop

```sh
pnpm install
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test
pnpm --filter shop dev    # http://127.0.0.1:4100
```

Needs Node 24+. TypeScript runs directly through Node's type stripping, so there is no build step,
and SQLite comes from the built-in `node:sqlite` module, so there are no native dependencies.
