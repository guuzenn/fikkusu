// Starts the agent-fix workflow through GitHub's repository_dispatch API.
import type { SentryEvent } from './sentry-event.ts';

export const DISPATCH_EVENT_TYPE = 'sentry-issue';
const MAX_FRAMES = 15;
const MAX_TEXT = 500;

export interface DispatchPayload {
  issue_id: string;
  event_id: string;
  title: string;
  culprit: string;
  exception: string;
  /** In-app frames only, where the error was thrown first. */
  stacktrace: string;
  release: string | null;
  environment: string | null;
  sentry_url: string;
}

function clip(text: string, max = MAX_TEXT): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function buildDispatchPayload(event: SentryEvent): DispatchPayload {
  const stacktrace = event.frames
    .filter((f) => f.inApp)
    .slice(-MAX_FRAMES)
    .reverse()
    .map((f) => `at ${f.function} (${f.filename}:${f.lineno ?? '?'})`)
    .join('\n');

  return {
    issue_id: event.issueId,
    event_id: event.eventId,
    title: clip(event.title, 200),
    culprit: clip(event.culprit, 200),
    exception: clip(`${event.exceptionType}: ${event.exceptionValue}`),
    stacktrace,
    release: event.release,
    environment: event.environment,
    sentry_url: event.sentryUrl,
  };
}

export interface Dispatcher {
  dispatch(payload: DispatchPayload): Promise<void>;
}

export class DispatchError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'DispatchError';
    this.status = status;
  }
}

export interface GitHubDispatcherOptions {
  /** "owner/name" */
  repo: string;
  token: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export function createGitHubDispatcher(options: GitHubDispatcherOptions): Dispatcher {
  const fetchImpl = options.fetchImpl ?? fetch;
  return {
    async dispatch(payload) {
      const response = await fetchImpl(`https://api.github.com/repos/${options.repo}/dispatches`, {
        method: 'POST',
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${options.token}`,
          'content-type': 'application/json',
          'user-agent': 'fikkusu-naitowocchi',
          'x-github-api-version': '2022-11-28',
        },
        body: JSON.stringify({ event_type: DISPATCH_EVENT_TYPE, client_payload: payload }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
      });
      if (response.status !== 204) {
        const detail = await response.text().catch(() => '');
        throw new DispatchError(
          `GitHub dispatch failed with ${response.status}: ${clip(detail, 200)}`,
          response.status,
        );
      }
    },
  };
}
