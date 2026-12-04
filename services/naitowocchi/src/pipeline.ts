// What happens to one Sentry event: dedupe, triage, safety gates, then dispatch or notify.
import { buildDispatchPayload, type Dispatcher } from './dispatch.ts';
import type { SentryEvent } from './sentry-event.ts';
import type { IssueStatus, Store } from './store.ts';
import type { Notifier } from './telegram.ts';
import { triage, type TriageResult } from './triage.ts';

export interface PipelineDeps {
  store: Store;
  dispatcher: Dispatcher;
  notifier: Notifier;
  /** NAITOWOCCHI_ENABLED. When false nothing is dispatched, whatever Telegram says. */
  enabled: boolean;
  maxDispatchesPerHour: number;
  /** Events from other environments (e.g. local development) are ignored. */
  environments: readonly string[];
  now: () => Date;
}

export type Outcome =
  | { kind: 'ignored-environment' }
  | { kind: 'duplicate' }
  | { kind: 'notified'; triage: TriageResult }
  | { kind: 'held'; status: Extract<IssueStatus, 'disabled' | 'paused' | 'rate-limited'> }
  | { kind: 'dispatched' }
  | { kind: 'dispatch-failed'; error: string };

export async function handleSentryEvent(deps: PipelineDeps, event: SentryEvent): Promise<Outcome> {
  const { store, notifier } = deps;
  const now = deps.now();

  if (!event.environment || !deps.environments.includes(event.environment)) {
    return { kind: 'ignored-environment' };
  }

  const result = triage(event);
  const claim = store.claimIssue(
    {
      issueId: event.issueId,
      title: event.title,
      classification: result.classification,
      environment: event.environment,
      release: event.release,
      sentryUrl: event.sentryUrl,
    },
    now,
  );
  if (!claim.shouldHandle) return { kind: 'duplicate' };

  if (result.classification !== 'code-bug') {
    store.setStatus(event.issueId, 'notified');
    if (claim.isNew) await notifier.notify({ type: 'triaged', event, triage: result });
    return { kind: 'notified', triage: result };
  }

  const hold = (status: 'disabled' | 'paused' | 'rate-limited'): Outcome => {
    store.setStatus(event.issueId, status);
    return { kind: 'held', status };
  };

  if (!deps.enabled) {
    const outcome = hold('disabled');
    if (claim.isNew) await notifier.notify({ type: 'held', event, reason: 'disabled' });
    return outcome;
  }
  if (store.isPaused()) {
    const outcome = hold('paused');
    if (claim.isNew) await notifier.notify({ type: 'held', event, reason: 'paused' });
    return outcome;
  }
  if (!store.reserveDispatchSlot(event.issueId, now, deps.maxDispatchesPerHour)) {
    const outcome = hold('rate-limited');
    if (claim.isNew) await notifier.notify({ type: 'held', event, reason: 'rate-limited' });
    return outcome;
  }

  try {
    await deps.dispatcher.dispatch(buildDispatchPayload(event));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    store.releaseDispatchSlot(event.issueId);
    store.setStatus(event.issueId, 'dispatch-failed');
    store.audit(now, 'naitowocchi', 'dispatch-failed', `${event.issueId}: ${message}`);
    await notifier.notify({ type: 'dispatch-failed', event, error: message });
    return { kind: 'dispatch-failed', error: message };
  }

  store.setStatus(event.issueId, 'dispatched');
  store.audit(now, 'naitowocchi', 'dispatched', `${event.issueId} release=${event.release ?? '?'}`);
  await notifier.notify({ type: 'dispatched', event, triage: result });
  return { kind: 'dispatched' };
}
