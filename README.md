# fikkusu

> フィックス — "fix", said the Japanese way.

Production errors become a PR with a fix and a regression test, pass policy checks, land on
staging, and wait for one click to ship to prod.

**Status:** Phase 0 (repo scaffolding). See [`docs/brief.md`](docs/brief.md) for the full plan.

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
```
