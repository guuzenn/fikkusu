import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Classification } from './triage.ts';

export type IssueStatus =
  | 'notified' // infra/unknown: told a human, nothing else to do
  | 'dispatching' // dispatch slot reserved, request in flight
  | 'dispatched' // fix job is running or ran
  | 'dispatch-failed'
  | 'rate-limited'
  | 'paused'
  | 'disabled';

/** States where a new event for the same issue must not start another job. */
const SETTLED: readonly IssueStatus[] = ['notified', 'dispatching', 'dispatched'];

export interface IssueRow {
  issueId: string;
  title: string;
  classification: Classification;
  status: IssueStatus;
  eventCount: number;
  environment: string | null;
  release: string | null;
  sentryUrl: string;
  firstSeen: string;
  lastSeen: string;
  dispatchedAt: string | null;
  prUrl: string | null;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS issues (
  issue_id       TEXT PRIMARY KEY,
  title          TEXT NOT NULL,
  classification TEXT NOT NULL,
  status         TEXT NOT NULL,
  event_count    INTEGER NOT NULL DEFAULT 1,
  environment    TEXT,
  release        TEXT,
  sentry_url     TEXT NOT NULL,
  first_seen     TEXT NOT NULL,
  last_seen      TEXT NOT NULL,
  dispatched_at  TEXT,
  pr_url         TEXT
);
CREATE INDEX IF NOT EXISTS issues_dispatched_at ON issues (dispatched_at);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id     INTEGER PRIMARY KEY,
  at     TEXT NOT NULL,
  actor  TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);
`;

const ISSUE_COLUMNS = `issue_id AS issueId, title, classification, status,
  event_count AS eventCount, environment, release, sentry_url AS sentryUrl,
  first_seen AS firstSeen, last_seen AS lastSeen, dispatched_at AS dispatchedAt, pr_url AS prUrl`;

export interface NewIssue {
  issueId: string;
  title: string;
  classification: Classification;
  environment: string | null;
  release: string | null;
  sentryUrl: string;
}

export class Store {
  readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;');
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  getIssue(issueId: string): IssueRow | undefined {
    return this.db
      .prepare(`SELECT ${ISSUE_COLUMNS} FROM issues WHERE issue_id = ?`)
      .get(issueId) as IssueRow | undefined;
  }

  recentIssues(limit: number): IssueRow[] {
    return this.db
      .prepare(`SELECT ${ISSUE_COLUMNS} FROM issues ORDER BY last_seen DESC LIMIT ?`)
      .all(limit) as unknown as IssueRow[];
  }

  /**
   * Records an event and says whether it should be acted on. Returns false when the issue is
   * already being handled (the dedupe rule: one job per issue). Synchronous, so two webhooks
   * for the same issue cannot both get `true`.
   */
  claimIssue(issue: NewIssue, now: Date): { isNew: boolean; shouldHandle: boolean } {
    const at = now.toISOString();
    const existing = this.getIssue(issue.issueId);
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO issues (issue_id, title, classification, status, environment, release,
             sentry_url, first_seen, last_seen)
           VALUES (?, ?, ?, 'notified', ?, ?, ?, ?, ?)`,
        )
        .run(
          issue.issueId,
          issue.title,
          issue.classification,
          issue.environment,
          issue.release,
          issue.sentryUrl,
          at,
          at,
        );
      return { isNew: true, shouldHandle: true };
    }

    this.db
      .prepare(
        `UPDATE issues SET event_count = event_count + 1, last_seen = ?, release = COALESCE(?, release)
         WHERE issue_id = ?`,
      )
      .run(at, issue.release, issue.issueId);
    return { isNew: false, shouldHandle: !SETTLED.includes(existing.status) };
  }

  setStatus(issueId: string, status: IssueStatus): void {
    this.db.prepare('UPDATE issues SET status = ? WHERE issue_id = ?').run(status, issueId);
  }

  /**
   * Takes one of the hourly dispatch slots if any is left. The slot is held by setting
   * dispatched_at before the GitHub call, so concurrent issues cannot overshoot the limit.
   */
  reserveDispatchSlot(issueId: string, now: Date, maxPerHour: number): boolean {
    const since = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
    const { n } = this.db
      .prepare('SELECT COUNT(*) AS n FROM issues WHERE dispatched_at > ?')
      .get(since) as { n: number };
    if (n >= maxPerHour) return false;
    this.db
      .prepare(`UPDATE issues SET status = 'dispatching', dispatched_at = ? WHERE issue_id = ?`)
      .run(now.toISOString(), issueId);
    return true;
  }

  /** A dispatch that never reached GitHub should not use up the hourly budget. */
  releaseDispatchSlot(issueId: string): void {
    this.db.prepare('UPDATE issues SET dispatched_at = NULL WHERE issue_id = ?').run(issueId);
  }

  dispatchesSince(since: Date): number {
    const { n } = this.db
      .prepare('SELECT COUNT(*) AS n FROM issues WHERE dispatched_at > ?')
      .get(since.toISOString()) as { n: number };
    return n;
  }

  isPaused(): boolean {
    const row = this.db.prepare(`SELECT value FROM settings WHERE key = 'paused'`).get() as
      { value: string } | undefined;
    return row?.value === 'true';
  }

  setPaused(paused: boolean): void {
    this.db
      .prepare(
        `INSERT INTO settings (key, value) VALUES ('paused', ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      )
      .run(String(paused));
  }

  audit(now: Date, actor: string, action: string, detail = ''): void {
    this.db
      .prepare('INSERT INTO audit_log (at, actor, action, detail) VALUES (?, ?, ?, ?)')
      .run(now.toISOString(), actor, action, detail);
  }

  auditLog(): { at: string; actor: string; action: string; detail: string }[] {
    return this.db
      .prepare('SELECT at, actor, action, detail FROM audit_log ORDER BY id')
      .all() as unknown as { at: string; actor: string; action: string; detail: string }[];
  }
}
