// The repository_dispatch payload sent by naitowocchi (see services/naitowocchi/src/dispatch.ts).
// It is built from Sentry data, and error messages can contain user input, so every field is
// treated as untrusted text: validated here, and only ever passed around as files or JSON.

export interface AgentPayload {
  issue_id: string;
  event_id: string;
  title: string;
  culprit: string;
  exception: string;
  stacktrace: string;
  release: string | null;
  environment: string | null;
  sentry_url: string;
}

const ISSUE_ID = /^[A-Za-z0-9_-]{1,40}$/;
const STRING_LIMITS: Record<string, number> = {
  event_id: 64,
  title: 300,
  culprit: 300,
  exception: 1_000,
  stacktrace: 5_000,
  sentry_url: 500,
};

// Drops control characters (except newline and tab) that could mess with terminals or Markdown.
function clean(text: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, max);
}

export function parsePayload(raw: unknown): AgentPayload {
  if (typeof raw !== 'object' || raw === null) throw new Error('payload must be an object');
  const p = raw as Record<string, unknown>;

  const issueId = String(p.issue_id ?? '');
  if (!ISSUE_ID.test(issueId)) throw new Error(`invalid issue_id: ${JSON.stringify(issueId)}`);

  const text = (key: string): string =>
    typeof p[key] === 'string' ? clean(p[key], STRING_LIMITS[key] ?? 300) : '';
  const nullable = (key: string): string | null =>
    typeof p[key] === 'string' ? clean(p[key], 100) : null;

  const sentryUrl = text('sentry_url');
  return {
    issue_id: issueId,
    event_id: text('event_id'),
    title: text('title') || 'Untitled error',
    culprit: text('culprit'),
    exception: text('exception'),
    stacktrace: text('stacktrace'),
    release: nullable('release'),
    environment: nullable('environment'),
    sentry_url: /^https:\/\/[\w.-]*sentry\.io\//.test(sentryUrl) ? sentryUrl : '',
  };
}
