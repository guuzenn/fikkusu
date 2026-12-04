// Entry points used by .github/workflows/agent-fix.yml. All input and output goes through files
// in a work directory so untrusted Sentry text never passes through a shell command line.
//
//   node tools/src/agent/cli.ts prepare <work-dir>
//     reads  <work-dir>/payload.raw.json
//     writes <work-dir>/payload.json, <work-dir>/prompt.md
//     prints issue_id=<id> (for $GITHUB_OUTPUT)
//
//   node tools/src/agent/cli.ts assess <work-dir> <run-url>
//     reads  payload.json, report.json (optional), agent-run.json (optional),
//            verify.json, changed-files.txt
//     writes title.txt, body.md
//     prints outcome=pr|escalate
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assess } from './assess.ts';
import { parsePayload } from './payload.ts';
import { parseAgentRun, type Verification } from './pr-body.ts';
import { buildPrompt } from './prompt.ts';

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function readJsonIfPresent(path: string): unknown {
  if (!existsSync(path)) return undefined;
  try {
    return readJson(path);
  } catch {
    return { invalid_json: true };
  }
}

function prepare(dir: string): void {
  const payload = parsePayload(readJson(join(dir, 'payload.raw.json')));
  writeFileSync(join(dir, 'payload.json'), JSON.stringify(payload, null, 2));
  writeFileSync(join(dir, 'prompt.md'), buildPrompt(payload));
  console.log(`issue_id=${payload.issue_id}`);
}

function runAssess(dir: string, runUrl: string): void {
  const payload = parsePayload(readJson(join(dir, 'payload.json')));
  const verification = readJson(join(dir, 'verify.json')) as Verification;
  const changedFiles = readFileSync(join(dir, 'changed-files.txt'), 'utf8')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  const result = assess({
    payload,
    rawReport: readJsonIfPresent(join(dir, 'report.json')),
    run: parseAgentRun(readJsonIfPresent(join(dir, 'agent-run.json'))),
    verification,
    changedFiles,
    runUrl,
  });
  writeFileSync(join(dir, 'title.txt'), result.title);
  writeFileSync(join(dir, 'body.md'), result.body);
  console.log(`outcome=${result.outcome}`);
}

const [command, dir, runUrl] = process.argv.slice(2);
if (command === 'prepare' && dir) prepare(dir);
else if (command === 'assess' && dir && runUrl) runAssess(dir, runUrl);
else {
  console.error('usage: cli.ts prepare <dir> | assess <dir> <run-url>');
  process.exit(64);
}
