// Decides what the workflow does with the agent's work: open a PR, or escalate to a human.
import type { AgentPayload } from './payload.ts';
import {
  buildEscalationBody,
  buildPrBody,
  prTitle,
  type AgentRun,
  type Verification,
} from './pr-body.ts';
import { checkReport } from './report.ts';

export interface AssessInput {
  payload: AgentPayload;
  /** Parsed FIKKUSU_REPORT.json, or undefined if the agent never wrote one. */
  rawReport: unknown;
  run: AgentRun;
  verification: Verification;
  /** Paths in the agent's diff (report file excluded). */
  changedFiles: string[];
  runUrl: string;
}

export type Assessment =
  | { outcome: 'pr'; title: string; body: string }
  | { outcome: 'escalate'; title: string; body: string };

export function assess(input: AssessInput): Assessment {
  const { payload, run, verification, changedFiles, runUrl } = input;
  const problems: string[] = [];
  const escalate = (report: Parameters<typeof buildEscalationBody>[1]): Assessment => ({
    outcome: 'escalate',
    title: `needs-human: ${payload.title.replace(/[\r\n]+/g, ' ').slice(0, 90)}`,
    body: buildEscalationBody(payload, report, problems, runUrl),
  });

  if (run.isError) problems.push('The agent run ended with an error or hit its budget limit.');

  if (input.rawReport === undefined) {
    problems.push('The agent did not write FIKKUSU_REPORT.json.');
    return escalate(null);
  }
  const checked = checkReport(input.rawReport);
  if (!checked.ok) {
    problems.push(...checked.errors.map((e) => `Invalid report: ${e}`));
    return escalate(null);
  }
  const { report } = checked;

  if (report.action === 'escalate') {
    problems.push('The agent decided this should not be fixed automatically.');
    return escalate(report);
  }
  if (changedFiles.length === 0) {
    problems.push('The agent reported a fix but changed no files.');
    return escalate(report);
  }

  // A fix whose own tests fail still becomes a PR so a human can see it; CI shows it red and
  // the policy check will not automerge it.
  return {
    outcome: 'pr',
    title: prTitle(payload),
    body: buildPrBody(payload, report, run, verification, runUrl),
  };
}
