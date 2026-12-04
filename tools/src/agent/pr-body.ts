import type { AgentPayload } from './payload.ts';
import type { FixReport } from './report.ts';

/** Summary of the Claude Code run, read from its `--output-format json` result. */
export interface AgentRun {
  costUsd: number | null;
  turns: number | null;
  durationMs: number | null;
  isError: boolean;
}

/** Results of the checks the workflow ran itself after the agent finished. */
export interface Verification {
  tests: boolean;
  typecheck: boolean;
  lint: boolean;
}

export const REPORT_MARKER = 'fikkusu-report';

export function parseAgentRun(raw: unknown): AgentRun {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    costUsd: num(r.total_cost_usd),
    turns: num(r.num_turns),
    durationMs: num(r.duration_ms),
    isError: r.is_error === true || r.subtype === 'error_max_budget_usd',
  };
}

// Keeps agent-written text from breaking out of the Markdown it is placed in.
function inline(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;'));
}

function block(text: string): string {
  return text.replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;'));
}

const mark = (ok: boolean) => (ok ? '✅ pass' : '❌ fail');

export function prTitle(payload: AgentPayload): string {
  const title = payload.title.replace(/[\r\n]+/g, ' ');
  // GitHub shows about 100 characters; "fix(shop): " takes 11 of them.
  return `fix(shop): ${title.length > 89 ? `${title.slice(0, 88)}…` : title}`;
}

export function buildPrBody(
  payload: AgentPayload,
  report: FixReport,
  run: AgentRun,
  verification: Verification,
  runUrl: string,
): string {
  const files = report.files_changed.map((f) => `- \`${inline(f)}\``).join('\n') || '- (none)';
  const cost = run.costUsd === null ? 'unknown' : `$${run.costUsd.toFixed(2)}`;
  const minutes = run.durationMs === null ? '?' : (run.durationMs / 60_000).toFixed(1);

  // Machine-readable copy for the policy check (Phase 5). Stored base64 so no field can close
  // the HTML comment early.
  const embedded = Buffer.from(
    JSON.stringify({ issue_id: payload.issue_id, release: payload.release, report }),
  ).toString('base64');

  return [
    `Automated fix for Sentry issue ${payload.sentry_url ? `[${payload.issue_id}](${payload.sentry_url})` : payload.issue_id}.`,
    '',
    `> ${inline(payload.exception || payload.title)}`,
    '',
    '### Root cause',
    block(report.root_cause),
    '',
    '### Fix',
    block(report.fix_summary),
    '',
    '### Files changed',
    files,
    '',
    `**Regression test:** ${inline(report.test_added ?? '(none)')}`,
    '',
    '### Checks run by the workflow after the agent',
    '',
    '| Check | Result |',
    '| --- | --- |',
    `| \`pnpm --filter shop test\` | ${mark(verification.tests)} |`,
    `| \`pnpm --filter shop typecheck\` | ${mark(verification.typecheck)} |`,
    `| \`pnpm lint\` | ${mark(verification.lint)} |`,
    '',
    `**Agent confidence:** ${report.confidence.toFixed(2)} · **cost:** ${cost} · **turns:** ${run.turns ?? '?'} · **time:** ${minutes} min · [workflow run](${runUrl})`,
    '',
    'Merging is decided by the `policy` check. Prod is only deployed after a human presses Go.',
    '',
    `<!-- ${REPORT_MARKER}:${embedded} -->`,
    '',
    '🤖 Fixed by [Claude Code](https://claude.com/claude-code) running headless in GitHub Actions',
  ].join('\n');
}

export function buildEscalationBody(
  payload: AgentPayload,
  report: FixReport | null,
  problems: string[],
  runUrl: string,
): string {
  const lines = [
    `The fix agent did not produce a pull request for Sentry issue ${payload.sentry_url ? `[${payload.issue_id}](${payload.sentry_url})` : payload.issue_id}.`,
    '',
    `> ${inline(payload.exception || payload.title)}`,
    '',
  ];
  if (problems.length > 0) {
    lines.push('### Why', ...problems.map((p) => `- ${inline(p)}`), '');
  }
  if (report) {
    lines.push('### Agent report', block(report.root_cause), '');
    if (report.fix_summary) lines.push(block(report.fix_summary), '');
    lines.push(`Confidence: ${report.confidence.toFixed(2)}`, '');
  }
  lines.push(`[Workflow run](${runUrl})`);
  return lines.join('\n');
}
