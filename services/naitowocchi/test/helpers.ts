import { readFileSync } from 'node:fs';
import type { Dispatcher, DispatchPayload } from '../src/dispatch.ts';
import type { PipelineDeps } from '../src/pipeline.ts';
import type { SentryEvent, StackFrame } from '../src/sentry-event.ts';
import { Store } from '../src/store.ts';
import type { Notification, Notifier } from '../src/telegram.ts';

export const eventAlertFixture = JSON.parse(
  readFileSync(new URL('./fixtures/event-alert.json', import.meta.url), 'utf8'),
) as Record<string, unknown>;

export const APP_FRAME: StackFrame = {
  filename: '/repo/apps/shop/src/lib/discount.ts',
  function: 'applyDiscount',
  lineno: 52,
  inApp: true,
};

export function makeEvent(overrides: Partial<SentryEvent> = {}): SentryEvent {
  return {
    issueId: '1001',
    eventId: 'e1',
    title: "TypeError: Cannot read properties of undefined (reading 'value')",
    culprit: 'applyDiscount(src/lib/discount)',
    release: 'a'.repeat(40),
    environment: 'staging',
    sentryUrl: 'https://sentry.io/issues/1001/',
    exceptionType: 'TypeError',
    exceptionValue: "Cannot read properties of undefined (reading 'value')",
    frames: [
      { filename: 'node:internal/process/task_queues', function: 'tick', lineno: 1, inApp: false },
      APP_FRAME,
    ],
    ...overrides,
  };
}

export class FakeDispatcher implements Dispatcher {
  calls: DispatchPayload[] = [];
  failWith: Error | null = null;
  /** Lets a test hold dispatches in flight to check for races. */
  gate: Promise<void> = Promise.resolve();

  async dispatch(payload: DispatchPayload): Promise<void> {
    await this.gate;
    if (this.failWith) throw this.failWith;
    this.calls.push(payload);
  }
}

export class FakeNotifier implements Notifier {
  sent: Notification[] = [];
  async notify(n: Notification): Promise<void> {
    this.sent.push(n);
  }
  types(): string[] {
    return this.sent.map((n) => (n.type === 'held' ? `held:${n.reason}` : n.type));
  }
}

export class Clock {
  current = new Date('2026-12-04T08:00:00Z');
  now = (): Date => new Date(this.current);
  advanceMinutes(minutes: number): void {
    this.current = new Date(this.current.getTime() + minutes * 60_000);
  }
}

export function makePipeline(overrides: Partial<PipelineDeps> = {}) {
  const store = new Store(':memory:');
  const dispatcher = new FakeDispatcher();
  const notifier = new FakeNotifier();
  const clock = new Clock();
  const deps: PipelineDeps = {
    store,
    dispatcher,
    notifier,
    enabled: true,
    maxDispatchesPerHour: 3,
    environments: ['prod', 'staging'],
    now: clock.now,
    ...overrides,
  };
  return { deps, store, dispatcher, notifier, clock };
}
