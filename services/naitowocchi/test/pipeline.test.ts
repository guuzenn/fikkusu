import { describe, expect, it } from 'vitest';
import { buildDispatchPayload } from '../src/dispatch.ts';
import { handleSentryEvent } from '../src/pipeline.ts';
import { makeEvent, makePipeline } from './helpers.ts';

const shippingOutage = () =>
  makeEvent({
    issueId: '2002',
    exceptionType: 'ShippingError',
    exceptionValue: 'Shipping API responded 500',
    frames: [
      {
        filename: '/repo/apps/shop/src/clients/shipping.ts',
        function: 'quote',
        lineno: 77,
        inApp: true,
      },
    ],
  });

describe('handleSentryEvent', () => {
  it('dispatches a code bug once and records it', async () => {
    const { deps, dispatcher, notifier, store } = makePipeline();
    await expect(handleSentryEvent(deps, makeEvent())).resolves.toEqual({ kind: 'dispatched' });

    expect(dispatcher.calls).toEqual([buildDispatchPayload(makeEvent())]);
    expect(notifier.types()).toEqual(['dispatched']);
    expect(store.getIssue('1001')).toMatchObject({
      status: 'dispatched',
      classification: 'code-bug',
      eventCount: 1,
      dispatchedAt: '2026-12-04T08:00:00.000Z',
    });
    expect(store.auditLog()).toMatchObject([{ actor: 'naitowocchi', action: 'dispatched' }]);
  });

  it('dedupes: later events for the same issue only bump the counter', async () => {
    const { deps, dispatcher, notifier, store } = makePipeline();
    await handleSentryEvent(deps, makeEvent());
    await expect(handleSentryEvent(deps, makeEvent({ eventId: 'e2' }))).resolves.toEqual({
      kind: 'duplicate',
    });
    await handleSentryEvent(deps, makeEvent({ eventId: 'e3' }));

    expect(dispatcher.calls).toHaveLength(1);
    expect(notifier.sent).toHaveLength(1);
    expect(store.getIssue('1001')?.eventCount).toBe(3);
  });

  it('dedupes concurrent deliveries of the same issue', async () => {
    const { deps, dispatcher } = makePipeline();
    let release!: () => void;
    dispatcher.gate = new Promise((r) => (release = r));

    const both = Promise.all([
      handleSentryEvent(deps, makeEvent({ eventId: 'e1' })),
      handleSentryEvent(deps, makeEvent({ eventId: 'e2' })),
    ]);
    release();
    const outcomes = await both;

    expect(outcomes.map((o) => o.kind).sort()).toEqual(['dispatched', 'duplicate']);
    expect(dispatcher.calls).toHaveLength(1);
  });

  it('only notifies for shipping outages and never dispatches', async () => {
    const { deps, dispatcher, notifier, store } = makePipeline();
    const outcome = await handleSentryEvent(deps, shippingOutage());

    expect(outcome).toMatchObject({ kind: 'notified', triage: { classification: 'infra' } });
    expect(dispatcher.calls).toHaveLength(0);
    expect(notifier.types()).toEqual(['triaged']);
    expect(store.getIssue('2002')?.status).toBe('notified');

    await handleSentryEvent(deps, shippingOutage());
    expect(notifier.sent).toHaveLength(1);
  });

  it('only notifies for unknown errors', async () => {
    const { deps, dispatcher } = makePipeline();
    const outcome = await handleSentryEvent(deps, makeEvent({ frames: [] }));
    expect(outcome).toMatchObject({ kind: 'notified', triage: { classification: 'unknown' } });
    expect(dispatcher.calls).toHaveLength(0);
  });

  it('ignores environments that are not watched', async () => {
    const { deps, dispatcher, store } = makePipeline();
    expect(await handleSentryEvent(deps, makeEvent({ environment: 'development' }))).toEqual({
      kind: 'ignored-environment',
    });
    expect(await handleSentryEvent(deps, makeEvent({ environment: null }))).toEqual({
      kind: 'ignored-environment',
    });
    expect(dispatcher.calls).toHaveLength(0);
    expect(store.getIssue('1001')).toBeUndefined();
  });

  describe('rate limit', () => {
    it('allows 3 dispatches per hour and holds the 4th', async () => {
      const { deps, dispatcher, notifier, store } = makePipeline();
      for (const id of ['1', '2', '3']) {
        expect((await handleSentryEvent(deps, makeEvent({ issueId: id }))).kind).toBe('dispatched');
      }
      expect(await handleSentryEvent(deps, makeEvent({ issueId: '4' }))).toEqual({
        kind: 'held',
        status: 'rate-limited',
      });
      expect(dispatcher.calls).toHaveLength(3);
      expect(store.getIssue('4')?.status).toBe('rate-limited');
      expect(notifier.types().at(-1)).toBe('held:rate-limited');
    });

    it('retries a rate-limited issue on its next event once the hour has passed', async () => {
      const { deps, dispatcher, notifier, clock } = makePipeline();
      for (const id of ['1', '2', '3', '4'])
        await handleSentryEvent(deps, makeEvent({ issueId: id }));

      clock.advanceMinutes(30);
      expect((await handleSentryEvent(deps, makeEvent({ issueId: '4' }))).kind).toBe('held');
      clock.advanceMinutes(31);
      expect((await handleSentryEvent(deps, makeEvent({ issueId: '4' }))).kind).toBe('dispatched');

      expect(dispatcher.calls.map((c) => c.issue_id)).toEqual(['1', '2', '3', '4']);
      // The repeat "still rate-limited" event did not spam Telegram.
      expect(notifier.types().filter((t) => t === 'held:rate-limited')).toHaveLength(1);
    });

    it('cannot be overshot by issues dispatched at the same time', async () => {
      const { deps, dispatcher } = makePipeline();
      let release!: () => void;
      dispatcher.gate = new Promise((r) => (release = r));

      const pending = ['1', '2', '3', '4', '5'].map((id) =>
        handleSentryEvent(deps, makeEvent({ issueId: id })),
      );
      release();
      const kinds = (await Promise.all(pending)).map((o) => o.kind);

      expect(kinds.filter((k) => k === 'dispatched')).toHaveLength(3);
      expect(dispatcher.calls).toHaveLength(3);
    });

    it('respects a configured limit of zero', async () => {
      const { deps, dispatcher } = makePipeline({ maxDispatchesPerHour: 0 });
      expect((await handleSentryEvent(deps, makeEvent())).kind).toBe('held');
      expect(dispatcher.calls).toHaveLength(0);
    });
  });

  describe('kill switches', () => {
    it('never dispatches when NAITOWOCCHI_ENABLED is off', async () => {
      const { deps, dispatcher, notifier, store } = makePipeline({ enabled: false });
      expect(await handleSentryEvent(deps, makeEvent())).toEqual({
        kind: 'held',
        status: 'disabled',
      });
      expect(dispatcher.calls).toHaveLength(0);
      expect(notifier.types()).toEqual(['held:disabled']);
      expect(store.getIssue('1001')?.dispatchedAt).toBeNull();
    });

    it('holds code bugs while paused, then picks them up after /resume', async () => {
      const { deps, dispatcher, store } = makePipeline();
      store.setPaused(true);
      expect(await handleSentryEvent(deps, makeEvent())).toEqual({
        kind: 'held',
        status: 'paused',
      });

      store.setPaused(false);
      expect((await handleSentryEvent(deps, makeEvent({ eventId: 'e2' }))).kind).toBe('dispatched');
      expect(dispatcher.calls).toHaveLength(1);
    });

    it('still notifies about infra issues while paused', async () => {
      const { deps, notifier, store } = makePipeline();
      store.setPaused(true);
      expect((await handleSentryEvent(deps, shippingOutage())).kind).toBe('notified');
      expect(notifier.types()).toEqual(['triaged']);
    });
  });

  describe('dispatch failures', () => {
    it('reports the failure, frees the slot, and retries on the next event', async () => {
      const { deps, dispatcher, notifier, store } = makePipeline({ maxDispatchesPerHour: 1 });
      dispatcher.failWith = new Error('GitHub dispatch failed with 401');

      expect(await handleSentryEvent(deps, makeEvent())).toEqual({
        kind: 'dispatch-failed',
        error: 'GitHub dispatch failed with 401',
      });
      expect(store.getIssue('1001')).toMatchObject({
        status: 'dispatch-failed',
        dispatchedAt: null,
      });
      expect(notifier.types()).toEqual(['dispatch-failed']);

      dispatcher.failWith = null;
      expect((await handleSentryEvent(deps, makeEvent({ eventId: 'e2' }))).kind).toBe('dispatched');
    });
  });
});
