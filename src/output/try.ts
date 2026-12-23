import type { Hide } from '../core/review/masking.js';
import { plural } from '../core/text/numbers.js';
import { documentOf, shownPlace, shownWith } from './safe.js';
import type { Shown } from './safe.js';
import { present } from '../core/text/present.js';

const LIMIT = 50;

export interface TriedFinding {
  line?: number;
  message: string;
  amount: number | null;
  severity: 'error' | 'warning';
  scope: 'project' | 'file';
}

// One answer about one file: a script rule gives one, a reviewer rule as many as --times asks for.
export interface TriedRun {
  // Null for what a rule about the whole project finds and names no file for.
  file: string | null;
  attempt: number;
  verdict: 'pass' | 'fail' | null;
  findings: TriedFinding[];
  waived: number;
  answer: string | null;
  prompt_chars: number | null;
}

export interface Tried {
  rule: string;
  // The folder of --law, or null.
  law: string | null;
  // The file of --rule-file and the ids of --types, or null.
  ruleFile: string | null;
  types: string[] | null;
  // False for a rule from a file that the law has no entry for.
  inLaw: boolean;
  // Whether the rule got the whole project in one call.
  project: boolean;
  kind: 'script' | 'reviewer';
  status: string;
  why: string | null;
  files: string[];
  times: number;
  dryRun: boolean;
  runs: TriedRun[];
  calls: number;
  maxChars: number;
}

interface Tally {
  findings: number;
  filesWithFindings: number;
  waived: number;
}

function tallyOf({ runs }: Tried): Tally {
  return {
    findings: runs.reduce((sum, run) => sum + run.findings.length, 0),
    filesWithFindings: new Set(runs.filter((run) => run.findings.length > 0 && run.file !== null).map((run) => run.file)).size,
    waived: runs.reduce((sum, run) => sum + run.waived, 0),
  };
}

export function tryJson(tried: Tried, hide: Hide): string {
  const { findings, filesWithFindings, waived } = tallyOf(tried);
  return documentOf({
    schema: 'lawcheck-try/0',
    rule: tried.rule,
    law: tried.law === null ? null : hide(tried.law),
    rule_file: tried.ruleFile === null ? null : hide(tried.ruleFile),
    types: tried.types,
    files: tried.files.length,
    summary: { findings, files_with_findings: filesWithFindings, waived, calls_made: tried.calls },
    runs: tried.runs,
    next: null,
  });
}

function countsText({ dryRun, times, files, runs, maxChars, project }: Tried, { findings, filesWithFindings }: Tally): string {
  const judged = plural(files.length, 'file');
  if (project) return `${findings > 0 ? `${plural(findings, 'finding')} about` : 'nothing found in'} the whole project (${judged})`;
  if (dryRun) return `dry run: ${plural(runs.filter((run) => present(run.prompt_chars) <= maxChars).length, 'reviewer call')}, none made`;
  if (times > 1) {
    const fails = runs.filter((run) => run.verdict === 'fail').length;
    return `${plural(runs.length, 'answer')} for ${judged}: ${fails} fail, ${runs.length - fails} pass`;
  }
  return findings > 0 ? `${plural(findings, 'finding')} in ${filesWithFindings} of ${judged}` : `nothing found in ${judged}`;
}

function callLine({ file, prompt_chars }: TriedRun, { times, maxChars }: Tried, shown: Shown): string {
  if (present(prompt_chars) > maxChars) return `${placeIn(file, shown)}  too large: a prompt of ${prompt_chars} characters; reviewer.max_chars is ${maxChars}`;
  return `${placeIn(file, shown)}  ${plural(times, 'call')}, a prompt of ${prompt_chars} characters`;
}

const placeIn = (file: string | null, shown: Shown): string => (file === null ? 'the whole project' : shown(file));

// Past the limit the list ends whole: no finding and no answer follows the first finding left out.
function runLines({ runs, rule, why, times }: Tried, shown: Shown): string[] {
  const lines: string[] = [];
  let left = LIMIT;
  for (const { file, attempt, verdict, findings } of runs) {
    const cut = findings.length > left;
    if (times > 1) lines.push(`${placeIn(file, shown)}  answer ${attempt} of ${times}: ${verdict}`);
    for (const { line, severity, message } of findings.slice(0, left)) {
      lines.push(`${file === null ? placeIn(file, shown) : shownPlace(file, line, shown)}  ${severity}[${rule}]  ${shown(message)}`);
      if (left === LIMIT && why !== null) lines.push(`  why:  ${why}`);
      left--;
    }
    if (cut) return lines;
  }
  return lines;
}

export function tryText(tried: Tried, hide: Hide): string {
  const shown = shownWith(hide);
  const tally = tallyOf(tried);
  const waived = tally.waived === 0 ? '' : `, ${tally.waived} waived`;
  const calls = tried.calls === 0 ? '' : `, ${plural(tried.calls, 'reviewer call')}`;
  const from = tried.ruleFile === null ? '' : ` in ${shown(tried.ruleFile)}`;
  const standing = tried.inLaw ? tried.status : 'not in the law';
  const lines = [`lawcheck: try ${tried.rule} (${tried.kind} rule${from}, ${standing})  ${countsText(tried, tally)}${waived}${calls}`];
  if (tried.dryRun) {
    lines.push('', ...tried.runs.filter((run) => run.attempt === 1).map((run) => callLine(run, tried, shown)));
    return lines.join('\n') + '\n';
  }
  if (tried.times > 1 || tally.findings > 0) lines.push('', ...runLines(tried, shown));
  if (tally.findings > LIMIT) lines.push(`... ${plural(tally.findings - LIMIT, 'more finding')} (--json lists all)`);
  return lines.join('\n') + '\n';
}
