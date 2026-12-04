// Explicit, boring rules. No LLM in the loop: we want to be able to say exactly why an error
// did or did not wake up the fixing agent.
import type { SentryEvent } from './sentry-event.ts';

export type Classification = 'code-bug' | 'infra' | 'unknown';

export interface TriageResult {
  classification: Classification;
  reason: string;
}

const UPSTREAM_CLIENT_FILES = [/(^|\/)clients\/shipping\.ts$/];
const NETWORK_FAILURE =
  /\b(ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|EPIPE|socket hang up|timed? ?out|TimeoutError)\b/i;
const UPSTREAM_5XX = /\b(upstream|api|gateway|responded|status)\b[^\n]{0,40}\b5\d\d\b/i;

export function triage(event: SentryEvent): TriageResult {
  const thrownFrom = event.frames[event.frames.length - 1];
  const message = `${event.exceptionType}: ${event.exceptionValue}`;

  const upstreamFrame = event.frames.find((f) =>
    UPSTREAM_CLIENT_FILES.some((pattern) => pattern.test(f.filename)),
  );
  if (upstreamFrame) {
    return { classification: 'infra', reason: `raised in ${upstreamFrame.filename}` };
  }
  const network = message.match(NETWORK_FAILURE);
  if (network) {
    return { classification: 'infra', reason: `network failure (${network[0]})` };
  }
  if (UPSTREAM_5XX.test(message)) {
    return { classification: 'infra', reason: 'upstream returned 5xx' };
  }

  if (thrownFrom?.inApp) {
    return {
      classification: 'code-bug',
      reason: `thrown in app code at ${thrownFrom.filename}:${thrownFrom.lineno ?? '?'}`,
    };
  }
  if (!thrownFrom) return { classification: 'unknown', reason: 'no stack trace' };
  return { classification: 'unknown', reason: `thrown outside app code (${thrownFrom.filename})` };
}
