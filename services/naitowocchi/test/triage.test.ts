import { describe, expect, it } from 'vitest';
import { parseSentryWebhook } from '../src/sentry-event.ts';
import { triage } from '../src/triage.ts';
import { APP_FRAME, eventAlertFixture, makeEvent } from './helpers.ts';

const SHIPPING_FRAME = {
  filename: '/repo/apps/shop/src/clients/shipping.ts',
  function: 'Object.quote',
  lineno: 71,
  inApp: true,
};

describe('parseSentryWebhook', () => {
  it('reads an event_alert payload', () => {
    const event = parseSentryWebhook('event_alert', eventAlertFixture);
    expect(event).toMatchObject({
      issueId: '6104512399',
      eventId: '68ad2fcbe9b44b8b9c3bd8e1f0b7a1c2',
      release: '3b02b9ce254db7b6560e195dcf0d14b1067ecabe',
      environment: 'staging',
      exceptionType: 'TypeError',
      sentryUrl: expect.stringContaining('/issues/6104512399/'),
    });
    expect(event?.frames.at(-1)).toEqual({
      filename: '/repo/apps/shop/src/services/cart.ts',
      function: 'summarizeCart',
      lineno: 88,
      inApp: true,
    });
  });

  it('reads an error payload the same way', () => {
    const data = (eventAlertFixture.data as { event: unknown }).event;
    const event = parseSentryWebhook('error', { action: 'created', data: { error: data } });
    expect(event?.issueId).toBe('6104512399');
  });

  it('ignores resources it does not handle and malformed bodies', () => {
    expect(parseSentryWebhook('issue', eventAlertFixture)).toBeNull();
    expect(parseSentryWebhook('installation', {})).toBeNull();
    expect(parseSentryWebhook(undefined, eventAlertFixture)).toBeNull();
    expect(parseSentryWebhook('event_alert', { data: { event: { title: 'no ids' } } })).toBeNull();
    expect(parseSentryWebhook('event_alert', 'nope')).toBeNull();
  });

  it('copes with events that have no exception', () => {
    const event = parseSentryWebhook('event_alert', {
      data: { event: { issue_id: 5, event_id: 'x', message: 'log line' } },
    });
    expect(event).toMatchObject({ issueId: '5', frames: [], title: 'Untitled error' });
  });
});

describe('triage', () => {
  it('treats errors thrown in app code as code bugs', () => {
    expect(triage(makeEvent())).toEqual({
      classification: 'code-bug',
      reason: 'thrown in app code at /repo/apps/shop/src/lib/discount.ts:52',
    });
  });

  it('classifies the real fixture as a code bug', () => {
    const event = parseSentryWebhook('event_alert', eventAlertFixture);
    expect(event && triage(event).classification).toBe('code-bug');
  });

  it('treats anything raised from the shipping client as infra, even though it is in_app', () => {
    const event = makeEvent({
      exceptionType: 'ShippingError',
      exceptionValue: 'Shipping API returned a malformed quote',
      frames: [APP_FRAME, SHIPPING_FRAME],
    });
    expect(triage(event)).toEqual({
      classification: 'infra',
      reason: 'raised in /repo/apps/shop/src/clients/shipping.ts',
    });
  });

  it.each([
    ['Error', 'read ECONNRESET'],
    ['Error', 'connect ECONNREFUSED 127.0.0.1:9000'],
    ['TimeoutError', 'The operation was aborted due to timeout'],
    ['Error', 'Shipping API request failed: timed out after 2000ms'],
    ['Error', 'socket hang up'],
  ])('treats %s: %s as infra', (type, value) => {
    const event = makeEvent({ exceptionType: type, exceptionValue: value });
    expect(triage(event).classification).toBe('infra');
  });

  it('treats upstream 5xx as infra', () => {
    const event = makeEvent({
      exceptionType: 'Error',
      exceptionValue: 'Payment API responded 503',
    });
    expect(triage(event)).toEqual({ classification: 'infra', reason: 'upstream returned 5xx' });
  });

  it('does not mistake numbers like prices for 5xx', () => {
    const event = makeEvent({ exceptionValue: 'Invalid quantity 500 for product 7' });
    expect(triage(event).classification).toBe('code-bug');
  });

  it('marks errors thrown outside app code as unknown', () => {
    const event = makeEvent({
      frames: [
        APP_FRAME,
        { filename: 'node_modules/ejs/lib/ejs.js', function: 'x', lineno: 1, inApp: false },
      ],
    });
    expect(triage(event)).toEqual({
      classification: 'unknown',
      reason: 'thrown outside app code (node_modules/ejs/lib/ejs.js)',
    });
  });

  it('marks errors without a stack trace as unknown', () => {
    expect(triage(makeEvent({ frames: [] }))).toEqual({
      classification: 'unknown',
      reason: 'no stack trace',
    });
  });
});
