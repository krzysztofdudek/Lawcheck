import { ruleKind } from './core/law/rule-files.js';
import type { Law } from './core/law/law.js';
import { CODES } from './core/report/codes.js';
import { Stop, usage } from './core/report/errors.js';
import type { ErrorItem } from './core/report/shapes.js';
import { cleanMessage } from './core/review/answer.js';
import type { RawFinding, RuleFile } from './core/rule-answers/shapes.js';
import { decode, isBinary, splitLines } from './core/text/lines.js';
import { onDisk } from './core/text/names.js';
import { nearPart } from './core/text/near.js';
import { plural } from './core/text/numbers.js';
import { comparePaths } from './core/text/order.js';
import { waivable, waive, waiversIn } from './core/waivers/waivers.js';
import { isFolder } from './adapters/disk/places.js';
import { documentOf, errorResult, usageError } from './args.js';
import type { CheckContext, Result } from './args.js';
import { shown } from './output.js';
import { numberFlag } from './steps/opening/args.js';
import type { Arguments } from './steps/opening/args.js';
import { openLaw } from './steps/opening/open-law.js';
import { fromCwd, isListedFile, isPattern, selectTargets } from './steps/opening/targets.js';
import { bytesOf, typeAll } from './steps/opening/work-files.js';
import { resolveCompanions } from './steps/running/companions.js';
import type { Companions } from './steps/running/companions.js';
import { providerOf } from './steps/running/provider.js';
import { callAll, NO_RECORD, preflight, remaining } from './steps/running/review-calls.js';
import { reviewOf } from './steps/running/review-state.js';
import type { Ask } from './steps/running/review-state.js';
import { guardRunner } from './steps/running/script-guard.js';
import { runScript } from './steps/running/script-rules.js';
import { ruleView } from './steps/running/script-view.js';
import { stopped } from './steps/running/stopped.js';
import { tools } from './thread.js';

const LIMIT = 50;

interface Found {
  line?: number;
  message: string;
  severity: 'error' | 'warning';
}

interface Run {
  file: string;
  attempt: number;
  verdict: 'pass' | 'fail' | null;
  findings: Found[];
  waived: number;
  answer: string | null;
  prompt_chars: number | null;
}

interface Outcome {
  rule: string;
  kind: 'script' | 'reviewer';
  status: string;
  why: string;
  files: string[];
  times: number;
  dryRun: boolean;
  runs: Run[];
  calls: number;
  maxChars: number;
}

export async function tryRule(args: Arguments, context: CheckContext, json: boolean): Promise<Result> {
  const id = args.words[0];
  if (id === undefined) return usageError('try takes the id of a rule: lawcheck try <rule> [<path or pattern>...]', json, 'try');
  const targets = args.words.slice(1);
  const times = numberFlag(args, '--times');
  const maxCalls = numberFlag(args, '--max-calls');
  const dryRun = args.flags.has('--dry-run');
  if (times === 0) return usageError('the flag --times takes a number of at least 1', json, 'try');
  const outcome = await stopped(async (): Promise<Outcome> => {
    const named = (law: Law) => {
      if (law.rules.has(id)) return;
      if (CODES.has(id)) throw usage(`'${id}' is a code of Lawcheck and no rule of the law; lawcheck check judges it`);
      throw usage(`the law has no rule '${id}'${nearPart(id, [...law.rules.keys()])}`);
    };
    const opened = openLaw(tools, { cwd: context.cwd, named });
    const { root, law, config, listed, files, read, kinds } = opened;
    const kind = ruleKind(kinds, id);
    if (kind === 'script' && (times !== null || dryRun || maxCalls !== null)) {
      throw usage(`--times, --dry-run and --max-calls go only with a reviewer rule, and ${id} is a script rule`);
    }
    if (dryRun && maxCalls !== null) throw usage('--max-calls does not go with --dry-run, which makes no call');
    if (kind === 'reviewer') {
      if (targets.length === 0) throw usage(`a reviewer rule is tried on the files you name, one call each: lawcheck try ${id} <file>...`);
      for (const word of targets) {
        if (isPattern(word) && !isListedFile({ root, cwd: context.cwd, files }, word)) throw usage(`a reviewer rule takes files one by one, and '${word}' is a pattern`);
        const path = fromCwd(root, context.cwd, word);
        if (!files.includes(path) && (path === '.' || isFolder(onDisk(root, path)))) throw usage(`a reviewer rule takes files one by one, and '${word}' is a directory`);
      }
    }
    const binary = (path: string) => isBinary(bytesOf(read, path));
    let chosen = selectTargets({ root, cwd: context.cwd, files, binary, listed }, targets);
    const { typed } = typeAll(tools.record, opened);
    const typeOf = new Map(typed.map((file) => [file.path, file.type]));
    if (targets.length === 0) {
      chosen = typed.filter((file) => file.rules.includes(id)).map((file) => file.path);
      if (chosen.length === 0) throw usage(`no file has a type that lists ${id}; name the files to try it on: lawcheck try ${id} <path or pattern>`);
    }
    const rule = law.rules.get(id)!;
    const severity = rule.status === 'enforced' ? 'error' : 'warning';
    const ruleIds = waivable(law);
    const ruleFiles: RuleFile[] = chosen.map((path) => {
      const text = decode(bytesOf(read, path));
      return { path, type: typeOf.get(path) ?? null, text, lines: splitLines(text) };
    });
    const waiversOf = new Map(ruleFiles.map((file) => [file.path, waiversIn(file, ruleIds).waivers]));
    const result: Outcome = { rule: id, kind, status: rule.status, why: rule.why, files: chosen, times: times ?? 1, dryRun, runs: [], calls: 0, maxChars: config.maxChars };

    if (kind === 'script') {
      const byFile = new Map<string, RawFinding[]>();
      for (const item of await runScript(tools, ruleView(tools.record, opened, typed), { rule: id, files: ruleFiles })) {
        const list = byFile.get(item.file);
        if (list === undefined) byFile.set(item.file, [item]);
        else list.push(item);
      }
      for (const file of ruleFiles) {
        const run: Run = { file: file.path, attempt: 1, verdict: null, findings: [], waived: 0, answer: null, prompt_chars: null };
        for (const item of byFile.get(file.path) ?? []) {
          if (item.line !== undefined && waive(waiversOf.get(file.path)!, id, item.line)) {
            run.waived++;
            continue;
          }
          run.findings.push({ ...(item.line === undefined ? {} : { line: item.line }), message: item.message, severity });
        }
        result.runs.push(run);
      }
      return result;
    }

    const reviewer = kinds.reviewers.get(id)!;
    let companions: Companions = new Map();
    if (reviewer.companion !== null) {
      guardRunner(tools.git, root);
      companions = await resolveCompanions(tools, { view: ruleView(tools.record, opened, typed), reviewers: kinds.reviewers }, [{ rule: id, files: ruleFiles }]);
    }
    const run = { root, law, config, reviewers: kinds.reviewers, companions };
    const prompts = ruleFiles.map((file) => ({ file, ...reviewOf(run, { path: file.path, text: file.text, waivers: waiversOf.get(file.path)! }, id).asked() }));
    const attempts = result.times;
    if (dryRun) {
      for (const item of prompts) {
        for (let attempt = 1; attempt <= attempts; attempt++) {
          result.runs.push({ file: item.file.path, attempt, verdict: null, findings: [], waived: 0, answer: null, prompt_chars: item.characters });
        }
      }
      return result;
    }
    const tooLarge: ErrorItem[] = prompts
      .filter((item) => item.characters > config.maxChars)
      .map((item) => ({
        code: 'too-large-to-review',
        file: item.file.path,
        line: null,
        message: `the prompt for ${id} holds ${item.characters} characters; reviewer.max_chars is ${config.maxChars}`,
        next: `try ${id} on a smaller file; raising reviewer.max_chars is the user's decision`,
      }));
    if (tooLarge.length > 0) throw new Stop(tooLarge);
    const cap = maxCalls ?? config.maxCalls;
    const provider = providerOf(tools, config, context.env);
    const blocked = preflight({ provider, config, cap, count: prompts.length * attempts, again: 'lawcheck check' });
    if (blocked.length > 0) throw new Stop(blocked);
    context.warn?.(`lawcheck: ${plural(prompts.length * attempts, 'reviewer call')} to ${config.provider}`);
    const asks: Ask[] = [];
    const meta = new Map<Ask, { attempt: number; characters: number }>();
    for (const item of prompts) {
      for (let attempt = 1; attempt <= attempts; attempt++) {
        const ask: Ask = { ...item.ask };
        asks.push(ask);
        meta.set(ask, { attempt, characters: item.characters });
      }
    }
    const answered = await callAll(tools, { asks, provider: provider!, writer: NO_RECORD, options: { cap, parallel: config.parallel, timeoutSeconds: config.timeout } });
    if (answered.failed.length > 0) {
      const again = 'run the same command again; try keeps no answer, so it makes every call again';
      throw new Stop(answered.failed.map((f) => ({ code: f.code, file: f.ask.file, line: null, message: f.message, next: f.fix === undefined ? again : `${f.fix}, then ${again}` })), answered.sent);
    }
    result.calls = answered.sent;
    for (const { ask, findings, answer } of answered.answered) {
      const left = remaining(findings, ask.waived);
      const { attempt, characters } = meta.get(ask)!;
      result.runs.push({
        file: ask.file,
        attempt,
        verdict: left.length === 0 ? 'pass' : 'fail',
        findings: left.map((f) => ({ ...(f.line === null ? {} : { line: f.line }), message: cleanMessage(f.message), severity })),
        waived: findings.length - left.length,
        answer,
        prompt_chars: characters,
      });
    }
    result.runs.sort((a, b) => comparePaths(a.file, b.file) || a.attempt - b.attempt);
    return result;
  });
  if ('errors' in outcome) return errorResult(outcome.errors, json, 'try', outcome.calls);
  for (const run of outcome.runs) run.findings.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  const findings = outcome.runs.reduce((sum, run) => sum + run.findings.length, 0);
  const code = outcome.dryRun || findings === 0 ? 0 : 1;
  return { code, stdout: json ? tryJson(outcome) : tryText(outcome) };
}

function tryJson(outcome: Outcome): string {
  const withFindings = new Set(outcome.runs.filter((run) => run.findings.length > 0).map((run) => run.file));
  return documentOf({
    schema: 'lawcheck-try/0',
    rule: outcome.rule,
    files: outcome.files.length,
    summary: {
      findings: outcome.runs.reduce((sum, run) => sum + run.findings.length, 0),
      files_with_findings: withFindings.size,
      waived: outcome.runs.reduce((sum, run) => sum + run.waived, 0),
      calls_made: outcome.calls,
    },
    runs: outcome.runs,
    next: null,
  });
}

export function tryText(outcome: Outcome): string {
  const n = outcome.files.length;
  const findings = outcome.runs.reduce((sum, run) => sum + run.findings.length, 0);
  const waived = outcome.runs.reduce((sum, run) => sum + run.waived, 0);
  const withFindings = new Set(outcome.runs.filter((run) => run.findings.length > 0).map((run) => run.file)).size;
  let counts: string;
  if (outcome.dryRun) {
    const calls = outcome.runs.filter((run) => run.prompt_chars! <= outcome.maxChars).length;
    counts = `dry run: ${plural(calls, 'reviewer call')}, none made`;
  } else if (outcome.times > 1) {
    const fails = outcome.runs.filter((run) => run.verdict === 'fail').length;
    counts = `${plural(outcome.runs.length, 'answer')} for ${plural(n, 'file')}: ${fails} fail, ${outcome.runs.length - fails} pass`;
  } else if (findings > 0) {
    counts = `${plural(findings, 'finding')} in ${withFindings} of ${plural(n, 'file')}`;
  } else {
    counts = `nothing found in ${plural(n, 'file')}`;
  }
  const lines = [
    `lawcheck: try ${outcome.rule} (${outcome.kind} rule, ${outcome.status})  ${counts}${waived === 0 ? '' : `, ${waived} waived`}${outcome.calls === 0 ? '' : `, ${plural(outcome.calls, 'reviewer call')}`}`,
  ];
  if (outcome.dryRun) {
    lines.push('');
    for (const run of outcome.runs.filter((r) => r.attempt === 1)) {
      const chars = run.prompt_chars!;
      lines.push(
        chars > outcome.maxChars
          ? `${shown(run.file)}  too large: a prompt of ${chars} characters; reviewer.max_chars is ${outcome.maxChars}`
          : `${shown(run.file)}  ${plural(outcome.times, 'call')}, a prompt of ${chars} characters`,
      );
    }
    return lines.join('\n') + '\n';
  }
  let printed = 0;
  let why = false;
  let cutOff = false;
  const print = (run: Run, found: Found) => {
    if (printed === LIMIT) {
      cutOff = true;
      return;
    }
    printed++;
    lines.push(`${shown(run.file)}${found.line === null || found.line === undefined ? '' : `:${found.line}`}  ${found.severity}[${outcome.rule}]  ${shown(found.message)}`);
    if (!why) {
      why = true;
      lines.push(`  why:  ${outcome.why}`);
    }
  };
  if (outcome.times > 1) {
    lines.push('');
    for (const run of outcome.runs) {
      if (!cutOff) lines.push(`${shown(run.file)}  answer ${run.attempt} of ${outcome.times}: ${run.verdict}`);
      for (const found of run.findings) print(run, found);
    }
  } else if (findings > 0) {
    lines.push('');
    for (const run of outcome.runs) for (const found of run.findings) print(run, found);
  }
  if (findings > printed) lines.push(`... ${plural(findings - printed, 'more finding')} (--json lists all)`);
  return lines.join('\n') + '\n';
}
