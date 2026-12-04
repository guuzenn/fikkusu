// Turns the parts of a Sentry webhook we care about into one flat shape.
//
// Supported resources (the `Sentry-Hook-Resource` header):
//   event_alert  alert rule fired; data.event is the full event (works on the free plan)
//   error        error.created; data.error is the full event (Business plan only)
// Everything else (issue, installation, comment, ...) is acknowledged and ignored.

export interface StackFrame {
  filename: string;
  function: string;
  lineno: number | null;
  inApp: boolean;
}

export interface SentryEvent {
  issueId: string;
  eventId: string;
  title: string;
  culprit: string;
  release: string | null;
  environment: string | null;
  sentryUrl: string;
  exceptionType: string;
  exceptionValue: string;
  /** Oldest call first, as Sentry sends them. The last frame is where the error was thrown. */
  frames: StackFrame[];
}

type Json = Record<string, unknown>;

function obj(value: unknown): Json | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Json)
    : undefined;
}

function str(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return undefined;
}

function parseFrames(stacktrace: unknown): StackFrame[] {
  const frames = obj(stacktrace)?.frames;
  if (!Array.isArray(frames)) return [];
  return frames.map((raw) => {
    const f = obj(raw) ?? {};
    return {
      filename: str(f.filename) ?? str(f.abs_path) ?? str(f.module) ?? '<unknown>',
      function: str(f.function) ?? '<anonymous>',
      lineno: typeof f.lineno === 'number' ? f.lineno : null,
      inApp: f.in_app === true,
    };
  });
}

export function parseSentryWebhook(
  resource: string | undefined,
  body: unknown,
): SentryEvent | null {
  const data = obj(obj(body)?.data);
  const event =
    resource === 'event_alert' ? obj(data?.event) : resource === 'error' ? obj(data?.error) : null;
  if (!event) return null;

  const issueId = str(event.issue_id) ?? str(event.group_id);
  const eventId = str(event.event_id);
  if (!issueId || !eventId) return null;

  // With chained errors the exception that was actually thrown comes last.
  const values = obj(event.exception)?.values;
  const exception = Array.isArray(values) ? obj(values[values.length - 1]) : undefined;

  return {
    issueId,
    eventId,
    title: str(event.title) ?? 'Untitled error',
    culprit: str(event.culprit) ?? '',
    release: str(event.release) ?? null,
    environment: str(event.environment) ?? null,
    sentryUrl: str(event.web_url) ?? str(event.issue_url) ?? str(event.url) ?? '',
    exceptionType: str(exception?.type) ?? '',
    exceptionValue: str(exception?.value) ?? '',
    frames: parseFrames(exception?.stacktrace ?? event.stacktrace),
  };
}
