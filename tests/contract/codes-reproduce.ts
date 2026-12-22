import { startFake, type Fake } from '../acceptance/fake-reviewer.ts';
import { atOnce, git, GIT_ENV, inTemp, lawcheck, lawcheckAt, startLawcheck } from '../acceptance/helpers.ts';
import { main } from '../../dist/main.js';
import { codesPage, exampleOf, shownRun } from './codes-page.ts';
import { CLEANUP, type Case, PENDING, type Pending, type Ready } from './codes-kit.ts';
import { firstCase } from './codes-cases.ts';
import { type Named, commandsNamed, documented, leadsTo, nextLine, supplied } from './codes-commands.ts';

export type Ran = { code: number | null; stdout: string; stderr: string };

export type Go = (argv: string[], env?: NodeJS.ProcessEnv, first?: boolean, cwd?: string) => Promise<Ran>;

export interface Repro {
  spec: Case;
  ready: Ready;
  doc: { code: string; kind: string; why: string };
  say: (message: string) => void;
  go: Go;
  out: string;
  document: any;
  text: Ran;
  json: Ran;
}

export function runnerOf(ready: Ready): Go {
  const { stderr, writes } = ready;
  const expecting = { ...(stderr === undefined ? {} : { stderr }), ...(writes === undefined ? {} : { writes }) };
  const stopped = async (argv: string[]) => {
    const running = startLawcheck(ready.cwd, argv, { env: ready.env ?? {}, ...expecting });
    await running.output(ready.stop!, 'stderr');
    running.kill('SIGTERM');
    return running.ended;
  };
  return (argv, env = {}, first = false, cwd = ready.cwd) =>
    first && ready.stop !== undefined
      ? stopped(argv)
      : ready.cli === undefined
      ? lawcheck(cwd, argv, { ...(ready.env ?? {}), ...env }, { nodeArgs: first ? (ready.node ?? []) : [], expect: first ? expecting : {} })
      : lawcheckAt(ready.cli, cwd, argv, { env: { ...(ready.env ?? {}), ...env }, expect: first ? expecting : {} });
}

export async function firstRuns(ready: Ready, go: Go): Promise<{ text: Ran; json: Ran }> {
  if (ready.inProcess !== true) return { text: await go(ready.argv, {}, true), json: await go([...ready.argv, '--json'], {}, true) };
  const context = { cwd: '/', env: {} };
  const broken = async () => {
    throw new Error('the handler broke');
  };
  return { text: { ...(await main(ready.argv, context, broken)), stderr: '' }, json: { ...(await main([...ready.argv, '--json'], context, broken)), stderr: '' } };
}

export const errorHead = (count: number, calls: number | undefined): string => `lawcheck: ERROR  ${count} error${count === 1 ? '' : 's'}${calls === undefined ? '' : `, ${calls} reviewer call${calls === 1 ? '' : 's'}`}\n`;

export function errorCaseProblems({ spec, ready, doc, say, out, document, text, json }: Repro): void {
  if (text.code !== 2 || json.code !== 2) say(`the exit codes are ${text.code} and ${json.code}, not 2`);
  const count = document.errors?.length ?? 0;
  if (ready.first !== undefined) {
    if (out.split('\n')[0] !== ready.first) say(`the first line is "${out.split('\n')[0]}", not "${ready.first}"`);
  } else if (!out.startsWith(errorHead(count, document.calls_made)) && !out.startsWith('error[usage]')) say(`the first line is not the error count of the JSON (${count})`);
  if (!out.includes(`error[${spec.code}]`)) say(`no error[${spec.code}] line in text`);
  if (!out.includes(`  why:  ${doc.why}`)) say(`the why line of the codes page is missing`);
  if (document.schema !== 'lawcheck-error/1' || !document.errors.some((e: { code: string; why: string }) => e.code === spec.code && e.why === doc.why)) say(`the JSON has no ${spec.code} error with the why of the codes page`);
}

export function findingCaseProblems({ spec, ready, say, out, document, text, json }: Repro): void {
  const wanted = ready.exit ?? 0;
  if (text.code !== wanted || json.code !== wanted) say(`the exit codes are ${text.code} and ${json.code}, not ${wanted}`);
  if (!document.findings?.some((f: { code: string }) => f.code === spec.code)) say(`the JSON has no ${spec.code} finding`);
  if (!out.includes(`[${spec.code}]`)) say(`no [${spec.code}] in text`);
  if (ready.first !== undefined && out.split('\n')[0] !== ready.first) say(`the first line is "${out.split('\n')[0]}", not "${ready.first}"`);
  for (const line of ready.exact ?? []) if (!out.split('\n').some((l) => l.startsWith(line))) say(`the line "${line}" is not in the output:\n${out}`);
}

export function reportProblems(r: Repro, dir: string): void {
  const { spec, ready, doc, say, out, document } = r;
  if (spec.code !== null && firstCase(spec.code) === spec) {
    const shown = shownRun(ready.argv, out, dir);
    if (exampleOf(codesPage(), spec.code) !== shown) say(`the Example of ${spec.code} in docs/codes.md is not the output of this case, which is:\n${shown}`);
  }
  if (ready.report === 'doctor') {
    if (document.schema !== 'lawcheck-doctor/0') say(`the schema is ${document.schema}`);
  } else if (doc.kind === 'exit 2') errorCaseProblems(r);
  else findingCaseProblems(r);
}

export function hintProblems({ ready, say, out }: Repro, pending: Pending | undefined): void {
  const gone = !out.includes(ready.hint!);
  if (pending === undefined && !gone) say(`the message holds ${ready.hint}`);
  if (pending !== undefined && pending.command !== ready.hint) say(`the pending entry names "${pending.command}", the message names ${ready.hint}`);
  if (pending !== undefined && gone) say(`pending as ${pending.finding} and now free of ${ready.hint}: take it out of the list`);
}

export function nextProblems({ ready, doc, say, document }: Repro, next: string | null): void {
  if (ready.report === 'doctor') return;
  const wanted = doc.kind === 'exit 2' || ready.exit === 1;
  if (wanted && next === null) say('the output has no next: line');
  const jsonNext = document.next as { command: string | null; text: string } | null | undefined;
  if (next !== null && jsonNext?.text !== next) say(`the JSON next is ${JSON.stringify(jsonNext)} and the text next is "${next}"`);
  if (next === null && jsonNext?.text !== undefined && wanted) say(`the JSON has a next and the text has none`);
  const command = jsonNext?.command ?? null;
  if (command !== null && !(next ?? '').includes(command)) say(`the JSON next.command "${command}" is not in the text next "${next}"`);
}

export function gitNamed({ ready, say }: Repro, next: string): void {
  const said = /\bgit ((?:fetch|config)[^,(;]*)/.exec(next);
  if (said === null) say(`the case runs a git command the line names, and "${next}" names none`);
  else git(ready.cwd, ...said[1]!.trim().split(/\s+/));
}

export async function followCommand({ spec, ready, say, go }: Repro, argv: string[], next: string, pending: Pending | undefined): Promise<boolean> {
  const text = `lawcheck ${argv.join(' ')}`;
  const further = ready.inProcess === true ? await main(argv, { cwd: ready.cwd, env: { ...GIT_ENV } }) : await go(argv, ready.follow?.env ?? {}, false, ready.follow?.cwd);
  const expected = ready.leads ?? ready.argv[0];
  if (argv[0] !== expected && !(expected === '--help' && argv[0] === '--help')) say(`the line "${next}" names lawcheck ${argv[0]}, and this case leads to ${expected}`);
  if (argv.includes('--help') && spec.code !== 'usage') say(`the line "${next}" sends the user to ${argv.join(' ')}, which only the next line of usage may do`);
  const gets = leadsTo(argv, further) === null;
  const stuck = pending !== undefined && pending.command === text;
  if (!stuck && !gets) say(`"${next}" does not get further: ${text}: ${leadsTo(argv, further)}\n${further.stdout}`);
  if (stuck && gets) say(`pending as ${pending.finding} and now gets further: ${text}; take it out of the list`);
  return stuck;
}

export async function followProblems(r: Repro, named: { commands: string[][]; base?: true }, next: string, pending: Pending | undefined): Promise<void> {
  const { ready, say } = r;
  if (named.base === true && ready.follow?.supply === undefined) say(`the line asks for --base and the case supplies none`);
  await ready.follow?.fix?.();
  if (ready.follow?.git === true) gitNamed(r, next);
  const seen = new Set<string>();
  let matched = pending === undefined;
  for (const command of named.commands) {
    const argv = ready.follow?.supply !== undefined ? supplied(command, ready.follow.supply) : command;
    const text = `lawcheck ${argv.join(' ')}`;
    if (seen.has(text)) continue;
    seen.add(text);
    const stuck = await followCommand(r, argv, next, pending);
    if (stuck) matched = true;
  }
  if (!matched) say(`the pending entry names "${pending!.command}", which the next line "${next}" does not name`);
}

export function parsedDocument(json: Ran): { document: any } | null {
  try {
    return { document: JSON.parse(json.stdout) };
  } catch {
    return null;
  }
}

export async function reproduce(spec: Case, dir: string, fake: Fake): Promise<string[]> {
  const problems: string[] = [];
  const say = (message: string) => problems.push(`${spec.id}: ${message}`);
  const ready = await spec.setup(dir, fake);
  const doc = documented().find((d) => d.code === spec.code) ?? { code: '', kind: 'doctor', why: '' };
  const go = runnerOf(ready);
  const { text, json } = await firstRuns(ready, go);
  const parsed = parsedDocument(json);
  if (parsed === null) {
    say(`--json prints no document: ${json.stdout}`);
    return problems;
  }
  const r: Repro = { spec, ready, doc, say, go, out: text.stdout, document: parsed.document, text, json };
  reportProblems(r, dir);
  const pending = PENDING.find((p) => p.case === spec.id);
  if (pending !== undefined && pending.code !== spec.code) say(`the pending entry names the code ${pending.code}, the case is ${spec.code}`);
  if (ready.hint !== undefined) {
    hintProblems(r, pending);
    return problems;
  }
  const next = nextLine(r.out);
  nextProblems(r, next);
  const named: Named = next === null ? null : commandsNamed(next, ready.argv);
  if (named !== null && 'problem' in named) say(named.problem);
  else if (named === null) {
    if (ready.follow !== undefined && Object.keys(ready.follow).length > 0) say(`the case follows a command and the next line "${next}" names none`);
    if (pending !== undefined) say(`the pending entry names "${pending.command}" and the next line names no command`);
  } else await followProblems(r, named, next!, pending);
  return problems;
}

// A case that registers a copy of the tool in CLEANUP shares that list with the others, so only the groups that register none run at once, and there the list is never emptied while a case runs, so a registration cannot be lost.
export async function runCases(cases: Case[], limit = 1): Promise<string[]> {
  CLEANUP.length = 0;
  const found = await atOnce(cases, limit, (spec) => spec.id, async (spec) => {
    const fake = await startFake();
    if (limit === 1) CLEANUP.length = 0;
    try {
      return await inTemp((dir) => reproduce(spec, dir, fake));
    } finally {
      await fake.close();
      const shared = limit > 1 && CLEANUP.length > 0;
      for (const remove of CLEANUP.splice(0)) remove();
      if (shared) throw new Error('a case of this group registers a copy of the tool in CLEANUP, which cases that run at once share');
    }
  });
  return found.flat();
}
