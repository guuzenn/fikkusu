// Telegram: outgoing notifications and the incoming /pause, /resume, /status commands.
// Uses the Bot API directly; no SDK needed for a handful of calls.
import type { SentryEvent } from './sentry-event.ts';
import type { Store } from './store.ts';
import type { TriageResult } from './triage.ts';

export type Notification =
  | { type: 'triaged'; event: SentryEvent; triage: TriageResult }
  | { type: 'dispatched'; event: SentryEvent; triage: TriageResult }
  | { type: 'held'; event: SentryEvent; reason: 'disabled' | 'paused' | 'rate-limited' }
  | { type: 'dispatch-failed'; event: SentryEvent; error: string };

export interface Notifier {
  notify(notification: Notification): Promise<void>;
}

export interface TelegramApi {
  sendMessage(chatId: string, html: string): Promise<void>;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function eventLine(event: SentryEvent): string {
  const where = [event.environment, event.release?.slice(0, 7)].filter(Boolean).join(' @ ');
  const link = event.sentryUrl ? ` · <a href="${escapeHtml(event.sentryUrl)}">Sentry</a>` : '';
  return `<b>${escapeHtml(event.title)}</b>\n<code>${escapeHtml(where)}</code>${link}`;
}

const HELD_REASONS = {
  disabled: 'NAITOWOCCHI_ENABLED is false (kill switch). No fix job was started.',
  paused: 'Paused from Telegram. Send /resume to let fix jobs run again.',
  'rate-limited': 'Hourly dispatch limit reached. It will be retried on the next occurrence.',
};

export function formatNotification(n: Notification): string {
  switch (n.type) {
    case 'triaged': {
      const label = n.triage.classification === 'infra' ? '🌩 Infra issue' : '❓ Unclassified error';
      return `${label}, no fix job started\n${eventLine(n.event)}\nWhy: ${escapeHtml(n.triage.reason)}`;
    }
    case 'dispatched':
      return `🛠 Fix job started\n${eventLine(n.event)}\nWhy: ${escapeHtml(n.triage.reason)}`;
    case 'held':
      return `⏸ Code bug held\n${eventLine(n.event)}\n${HELD_REASONS[n.reason]}`;
    case 'dispatch-failed':
      return `⚠️ Could not start fix job\n${eventLine(n.event)}\n<code>${escapeHtml(n.error)}</code>`;
  }
}

export function createTelegramApi(token: string, fetchImpl: typeof fetch = fetch): TelegramApi {
  return {
    async sendMessage(chatId, html) {
      const response = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: html,
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`Telegram sendMessage failed with ${response.status}`);
    },
  };
}

/** Notifications are best effort: a Telegram outage must never block triage or dispatch. */
export function createTelegramNotifier(api: TelegramApi | null, chatId: string): Notifier {
  return {
    async notify(notification) {
      if (!api || !chatId) return;
      try {
        await api.sendMessage(chatId, formatNotification(notification));
      } catch (err) {
        console.error('telegram notify failed:', err instanceof Error ? err.message : err);
      }
    },
  };
}

export interface CommandDeps {
  store: Store;
  api: TelegramApi | null;
  allowedUserIds: readonly string[];
  enabled: boolean;
  maxDispatchesPerHour: number;
  now: () => Date;
}

interface TelegramUpdate {
  message?: { text?: string; chat?: { id?: number | string }; from?: { id?: number | string } };
}

/** Handles one Telegram update. Returns the reply text, or null if the update was ignored. */
export async function handleTelegramUpdate(
  deps: CommandDeps,
  update: TelegramUpdate,
): Promise<string | null> {
  const text = update.message?.text?.trim();
  const chatId = update.message?.chat?.id;
  const userId = update.message?.from?.id;
  if (!text?.startsWith('/') || chatId === undefined || userId === undefined) return null;

  const command = text.split(/\s+/)[0]?.split('@')[0]?.toLowerCase();
  const now = deps.now();
  const actor = `telegram:${userId}`;
  let reply: string;

  if (!deps.allowedUserIds.includes(String(userId))) {
    deps.store.audit(now, actor, 'denied', command ?? '');
    reply = 'You are not on the allowlist for this bot.';
  } else if (command === '/pause') {
    deps.store.setPaused(true);
    deps.store.audit(now, actor, 'pause');
    reply = '⏸ Paused. New code bugs will be recorded but no fix jobs will start.';
  } else if (command === '/resume') {
    deps.store.setPaused(false);
    deps.store.audit(now, actor, 'resume');
    reply = deps.enabled
      ? '▶️ Resumed. Fix jobs can start again.'
      : '▶️ Unpaused, but NAITOWOCCHI_ENABLED is false on the server, so nothing will run.';
  } else if (command === '/status') {
    reply = statusText(deps, now);
  } else {
    reply = 'Commands: /status, /pause, /resume';
  }

  if (deps.api) await deps.api.sendMessage(String(chatId), reply);
  return reply;
}

function statusText(deps: CommandDeps, now: Date): string {
  const state = !deps.enabled
    ? 'disabled (kill switch)'
    : deps.store.isPaused()
      ? 'paused'
      : 'active';
  const used = deps.store.dispatchesSince(new Date(now.getTime() - 60 * 60 * 1000));
  const recent = deps.store
    .recentIssues(5)
    .map((i) => `• ${escapeHtml(i.title.slice(0, 60))} [${i.classification}, ${i.status}]`);
  return [
    `State: <b>${state}</b>`,
    `Dispatches in the last hour: ${used}/${deps.maxDispatchesPerHour}`,
    recent.length ? `Recent issues:\n${recent.join('\n')}` : 'No issues yet.',
  ].join('\n');
}
