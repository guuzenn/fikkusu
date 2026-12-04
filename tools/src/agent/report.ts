// FIKKUSU_REPORT.json, written by the agent. Validated strictly because policy decisions (and
// the PR body) are built from it.

export interface FixReport {
  action: 'fix' | 'escalate';
  root_cause: string;
  fix_summary: string;
  files_changed: string[];
  test_added: string | null;
  confidence: number;
}

export type ReportCheck = { ok: true; report: FixReport } | { ok: false; errors: string[] };

function shortText(value: unknown, max = 2_000): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
}

export function checkReport(raw: unknown): ReportCheck {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, errors: ['report must be a JSON object'] };
  }
  const r = raw as Record<string, unknown>;
  const errors: string[] = [];

  const action = r.action;
  if (action !== 'fix' && action !== 'escalate') errors.push('action must be "fix" or "escalate"');

  const rootCause = shortText(r.root_cause);
  if (!rootCause) errors.push('root_cause is required');

  const fixSummary = shortText(r.fix_summary) ?? (action === 'escalate' ? '' : null);
  if (fixSummary === null) errors.push('fix_summary is required');

  const files = r.files_changed ?? [];
  const filesOk =
    Array.isArray(files) && files.every((f) => typeof f === 'string' && f.length < 300);
  if (!filesOk) errors.push('files_changed must be an array of paths');

  const testAdded = shortText(r.test_added, 300);
  if (action === 'fix' && !testAdded) errors.push('test_added is required when action is "fix"');

  const confidence = r.confidence;
  if (typeof confidence !== 'number' || !(confidence >= 0 && confidence <= 1)) {
    errors.push('confidence must be a number between 0 and 1');
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    report: {
      action: action as FixReport['action'],
      root_cause: rootCause as string,
      fix_summary: fixSummary as string,
      files_changed: (files as string[]).slice(0, 50),
      test_added: testAdded,
      confidence: confidence as number,
    },
  };
}
