import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import { join, posix } from 'node:path';
import { parse, stringify } from 'yaml';
import { git, GIT_ENV, inTemp, lawcheck, read, ROOT, write } from './helpers.ts';
import { judge, loadConfig, render } from '../guard/guard.ts';
import { matchesAny } from '../guard/glob.ts';

const ADVISORY = new Set(['errors-name-the-fix', 'docs-state-facts']);
// The suite guard reads every test file of both trees with one git process each, which is most of this test's time on a slow runner. The tests are left out before the commits it judges, so no test changes between them and the verdict on the law file depends on none of them; the clone keeps the guard, which judges by the base's own copy, the harness, and the ledgers the guard reads on every run.
const KEPT_FOR_THE_GUARD = new Set(['guard', 'harness', 'sabotage', 'numbers.ts', 'run.ts', 'weakenings.md']);
const WAIVERS: { file: string; rule: string; reason: string }[] = [];
const UNRESOLVED = [{ file: 'scripts/grammars.ts', what: '..', answer: 'none', reason: 'unfollowed' }];
const UNSORTED = new Set(['tests/harness/alone.ts', 'tests/harness/chosen.ts', 'tests/harness/fakes.ts', 'tests/harness/invariants.ts', 'tests/harness/merge.ts', 'tests/harness/processes.ts', 'tests/harness/reporter.ts', 'tests/harness/shards.ts', 'tests/harness/start.ts', 'tests/harness/tool.ts', 'tests/guard/constants.ts', 'tests/guard/guard.ts', 'tests/guard/guard.test.ts', 'tests/guard/source.ts']);

interface Finding {
  code: string;
  rule: string | null;
  severity: string;
  file: string;
  line?: number;
  message: string;
}

interface Report {
  result: string;
  scope: { mode: string };
  findings: Finding[];
  waivers: { file: string; rule: string; reason: string }[];
  unresolved: { file: string; what: string; answer: string; reason: string | null }[];
}

function seeRepository(): void {
  try {
    execFileSync('git', ['rev-parse', '--git-dir'], { cwd: ROOT, env: GIT_ENV, stdio: 'ignore' });
  } catch {
    throw new Error('could not run: git cannot see the repository');
  }
}

function cloneOfHead(dir: string): string {
  seeRepository();
  const repo = join(dir, 'clone');
  // --shared copies no object file: a checkout with thousands of loose objects spent most of the time of these tests on a loaded disk copying them.
  git(dir, 'clone', '-q', '--shared', ROOT, repo);
  return repo;
}

function exempted(lawText: string): string[] {
  const law = parse(lawText) as { types: { source: { paths: string[] } } };
  return law.types.source.paths
    .filter((pattern) => pattern.startsWith('!'))
    .flatMap((pattern) => {
      const list = /^!((?:[\w-]+\/)+)\{([^}]*)\}\.ts$/.exec(pattern);
      return list === null ? [pattern.slice(1)] : list[2]!.split(',').map((name) => `${list[1]}${name}.ts`);
    });
}

async function blocking(repo: string): Promise<{ report: Report; found: string[] }> {
  const run = await lawcheck(repo, ['check', '--full', '--base', 'HEAD', '--json']);
  assert.equal(run.stderr, '');
  assert.equal(run.code, 0, run.stdout);
  const report = JSON.parse(run.stdout) as Report;
  assert.equal(report.result, 'pass');
  assert.equal(report.scope.mode, 'full');
  const found = report.findings
    .filter((f) => f.rule === null || !ADVISORY.has(f.rule))
    .map((f) => `${f.file}:${f.line ?? ''} ${f.severity}[${f.code}] ${f.message}`)
    .sort();
  return { report, found };
}

test('question 160: the committed tree has no finding of an enforced rule and none of a built-in code, and only the waivers and the unresolved use listed here', async () => {
  await inTemp(async (dir) => {
    const repo = cloneOfHead(dir);
    const { report, found } = await blocking(repo);
    assert.deepEqual(found, []);
    assert.deepEqual(report.waivers.map((w) => ({ file: w.file, rule: w.rule, reason: w.reason })), WAIVERS);
    assert.deepEqual(report.unresolved.map((u) => ({ file: u.file, what: u.what, answer: u.answer, reason: u.reason })), UNRESOLVED);
  });
});

test('question 160: the files of src that the law leaves without a type are only those it left out when it landed, so the list only shrinks', () => {
  seeRepository();
  const law = git(ROOT, 'show', 'HEAD:.lawcheck/law.yaml');
  assert.deepEqual(exempted(law).filter((name) => !UNSORTED.has(name)), []);
  const widened = parse(law) as { types: { source: { paths: string[] } } };
  widened.types.source.paths.push('!src/{law-set}.ts', '!src/providers/{sneak}.ts', '!src/steps/**');
  assert.deepEqual(exempted(stringify(widened)).filter((name) => !UNSORTED.has(name)), ['src/law-set.ts', 'src/providers/sneak.ts', 'src/steps/**']);
});

interface LawType {
  paths: string[];
  types?: Record<string, LawType>;
}

function expanded(pattern: string): string[] {
  const brace = /^([^{]*)\{([^}]*)\}(.*)$/.exec(pattern);
  return brace === null ? [pattern] : brace[2]!.split(',').flatMap((part) => expanded(`${brace[1]}${part}${brace[3]}`));
}

// Every file the law leaves out of a type of any level, and every file of a type that only holds files until they move.
function unmoved(lawText: string): string[] {
  const of = (types: Record<string, LawType>): string[] =>
    Object.entries(types).flatMap(([id, type]) => [
      ...type.paths.filter((pattern) => id.endsWith('-unmoved') || pattern.startsWith('!')).map((pattern) => pattern.replace(/^!/, '')),
      ...of(type.types ?? {}),
    ]);
  return [...new Set(of((parse(lawText) as { types: Record<string, LawType> }).types).flatMap(expanded))];
}

function listProblems(lawText: string, list: ReadonlySet<string>, files: string[]): string[] {
  const held = unmoved(lawText);
  return [
    ...held.filter((name) => !list.has(name)).map((name) => `${name} is left out by the law and not listed here`),
    ...[...list].filter((name) => !held.includes(name)).map((name) => `${name} is listed here and the law leaves it out no more`),
    ...held.filter((name) => !files.includes(name)).map((name) => `${name} is left out by the law and is no file`),
  ].sort();
}

test('question 160: the files the law names as not moved yet are exactly those listed here and each is there, so no name comes in and none comes back', () => {
  seeRepository();
  const law = git(ROOT, 'show', 'HEAD:.lawcheck/law.yaml');
  const files = git(ROOT, 'ls-tree', '-r', '--name-only', 'HEAD').split('\n');
  assert.deepEqual(listProblems(law, UNSORTED, files), []);
  const changed = (change: (types: Record<string, LawType>) => void): string => {
    const doc = parse(law) as { types: Record<string, LawType> };
    change(doc.types);
    return stringify(doc);
  };
  // A name comes in: in the list of src/, in a type below another, and in a type that only holds files until they move.
  const grown = changed((types) => {
    types.source!.paths.push('!src/main.cts');
    types.source!.types!.output!.paths.push('!src/output/{sarif}.ts');
    types['late-unmoved'] = { paths: ['scripts/grammars.ts'] };
  });
  assert.deepEqual(listProblems(grown, UNSORTED, [...files, 'src/main.cts']), ['scripts/grammars.ts', 'src/main.cts', 'src/output/sarif.ts'].map((name) => `${name} is left out by the law and not listed here`));
  // A file moves: its name has to leave the law and the list, and once it left the list the law cannot take it back.
  const [moved] = UNSORTED;
  const left = files.filter((name) => name !== moved);
  const shorter = new Set([...UNSORTED].filter((name) => name !== moved));
  assert.deepEqual(listProblems(law, UNSORTED, left), [`${moved} is left out by the law and is no file`]);
  assert.deepEqual(listProblems(law, shorter, files), [`${moved} is left out by the law and not listed here`]);
  const without = changed((types) => {
    types['test-code']!.types!['test-harness']!.paths = types['test-code']!.types!['test-harness']!.paths.flatMap(expanded).filter((pattern) => pattern !== `!${moved}`);
  });
  assert.deepEqual(listProblems(without, UNSORTED, left), [`${moved} is listed here and the law leaves it out no more`]);
  assert.deepEqual(listProblems(without, shorter, left), []);
});

function sourceProblems(lawText: string): string[] {
  const { source } = (parse(lawText) as { types: Record<string, LawType> }).types;
  const below = (types: Record<string, LawType>): string[] => Object.values(types).flatMap((type) => [...type.paths, ...below(type.types ?? {})]);
  return [
    ...(source!.paths.join() === 'src/**' ? [] : [`source takes ${source!.paths.join(' ')}`]),
    ...below(source!.types!).filter((pattern) => pattern.startsWith('!')).map((pattern) => `a type below source leaves out ${pattern.slice(1)}`),
  ];
}

test('test 1532: no file of src is left out of the law of this repository, so source has the one pattern src/** and no type below it leaves a file out', () => {
  seeRepository();
  const law = git(ROOT, 'show', 'HEAD:.lawcheck/law.yaml');
  assert.deepEqual(sourceProblems(law), []);
  const widened = parse(law) as { types: Record<string, LawType> };
  widened.types.source!.paths.push('!src/cli.ts');
  widened.types.source!.types!.adapter!.types!.git!.paths.push('!src/adapters/git/git.ts');
  assert.deepEqual(sourceProblems(stringify(widened)), ['source takes src/** !src/cli.ts', 'a type below source leaves out src/adapters/git/git.ts']);
});

test('question 160: a committed break of each script rule and a forbidden use are found by the same check', async () => {
  await inTemp(async (dir) => {
    const repo = cloneOfHead(dir);
    write(repo, 'src/core/law/break.ts', ["import { readFileSync } from 'node:fs';", "import { step } from '../../steps/opening/break.js';", 'export const now = (): number => Date.now() + step() + readFileSync.length;', ''].join('\n'));
    write(repo, 'src/steps/opening/break.ts', ["import { other } from './cycle.js';", 'export let count = other;', 'export const step = (): number => Number(process.env.N);', 'export const here = (): string => import.meta.url;', ''].join('\n'));
    write(repo, 'src/steps/opening/cycle.ts', ["import { count } from './break.js';", 'export const other = (): number => count;', ''].join('\n'));
    write(repo, 'src/commands/one/break.ts', ["import { two } from '../two/break.js';", `export const one = (a: 1, b: 2, c: 3, d: 4, e: 5) => [two, a, b, c, d, e, ${'1'.repeat(80)}];`, ...Array.from({ length: 399 }, () => '// a line'), ''].join('\n'));
    write(repo, 'src/commands/two/break.ts', 'export const two = 2;\nexport const other = () => two;\n');
    write(repo, 'src/steps/running/break.ts', "import { realPath } from '../../adapters/disk/places.js';\nexport const throughTheDisk = (path: string): string => realPath(path);\n");
    write(repo, 'src/commands/two/clock.ts', 'export const stamp = (): string => `${process.platform} ${Date.now()}`;\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'break');
    const { found } = await blocking(repo);
    const unread = (file: string) => ['comments-say-why', 'next-keeps-the-users-word'].map((rule) => `${file}: warning[not-reviewed] ${rule} has no verdict for this content`);
    const twin = (file: string) => `warning[names-have-one-home] defines the function other, and so does ${file}; keep one and import it, or name what differs`;
    assert.deepEqual(found, [
      ...['src/core/law/break.ts', 'src/steps/opening/break.ts', 'src/steps/opening/cycle.ts', 'src/commands/one/break.ts', 'src/commands/two/break.ts', 'src/steps/running/break.ts', 'src/commands/two/clock.ts'].flatMap(unread),
      'src/core/law/break.ts:1 warning[layer-imports] imports node:fs, which law-model may not; it may import from outside: yaml',
      'src/core/law/break.ts:2 warning[forbidden-use] law-model may not use opening (src/steps/opening/break.ts); its may_use is [law-model, report, text]',
      'src/core/law/break.ts:3 warning[pure-layers] reads the clock; a law-model module takes what it needs as an argument',
      'src/steps/opening/break.ts:1 warning[no-import-cycles] imports src/steps/opening/cycle.ts, which imports this file back; move what both need into a module that imports neither',
      'src/steps/opening/break.ts:2 warning[modules-only-declare] keeps the variable count between calls; pass the state in, or hold it in an object the caller creates',
      'src/steps/opening/break.ts:3 warning[programs-own-the-process] uses process.env outside the programs; take it from the context the program passes',
      'src/steps/opening/break.ts:3 warning[pure-layers] reads process; an opening module takes what it needs as an argument',
      'src/steps/running/break.ts:1 warning[forbidden-use] running may not use disk (src/adapters/disk/places.ts); its may_use is [running, opening, core]',
      'src/commands/two/clock.ts:1 warning[pure-layers] reads process; a command module takes what it needs as an argument',
      'src/commands/two/clock.ts:1 warning[pure-layers] reads the clock; a command module takes what it needs as an argument',
      "src/steps/opening/break.ts:4 warning[own-paths-in-one-place] reads import.meta; src/adapters/own-files/ computes every path into Lawcheck's own folder, so ask it",
      'src/steps/opening/cycle.ts:1 warning[no-import-cycles] imports src/steps/opening/break.ts, which imports this file back; move what both need into a module that imports neither',
      `src/steps/opening/cycle.ts:2 ${twin('src/commands/two/break.ts')}`,
      'src/commands/one/break.ts: warning[files-stay-small] has 401 lines, and the most is 400; move one of its jobs into a module of its own',
      'src/commands/one/break.ts:1 warning[commands-stay-apart] uses src/commands/two/break.ts of the command two; move what both commands need into src/steps/',
      'src/commands/one/break.ts:2 warning[functions-stay-small] one has 5 parameters, and the most is 4; pass what belongs together as one object',
      'src/commands/one/break.ts:2 warning[lines-stay-readable] has 156 characters of code, its strings and comments left out, and the most is 140; break the line, or give a part of it a name',
      `src/commands/two/break.ts:2 ${twin('src/steps/opening/cycle.ts')}`,
    ].sort());
  });
});

const BY_HAND = [
  "export const lost = { code: 'no-git', file: null, line: null, message: 'git is gone' };",
  "export const step = 'fix it, then run lawcheck check';",
  'export function quiet(read: () => void): boolean {',
  '  try {',
  '    read();',
  '    return true;',
  '  } catch {',
  '    return false;',
  '  }',
  '}',
  'export const ignored = (work: Promise<void>): Promise<void> => work.catch(() => undefined);',
  'export function told(read: () => void): boolean {',
  '  try {',
  '    read();',
  '    return true;',
  '  } catch {',
  '    // A read that fails counts as no read.',
  '    return false;',
  '  }',
  '}',
  'export const given = (code: string, message: string) => ({ code, file: null, line: null, message });',
  'export const finding = (code: string, rule: string, file: string, message: string) => ({ code, rule, file, message });',
  'export function outer(read: () => void, tidy: () => void): void {',
  '  try {',
  '    read();',
  '  } catch {',
  '    try {',
  '      tidy();',
  '    } catch {',
  '      // Tidying may fail.',
  '    }',
  '  }',
  '}',
  '',
];

test('test 1541: an error and a next step written by hand outside src/core/report/, and a catch that drops its error without a word, are found by the same check', async () => {
  await inTemp(async (dir) => {
    const repo = cloneOfHead(dir);
    write(repo, 'src/steps/opening/by-hand.ts', BY_HAND.join('\n'));
    write(repo, 'src/core/report/by-hand.ts', "export const built = { code: 'no-git', file: null, line: null, message: 'git is gone', next: 'fix it, then run lawcheck check' };\n");
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'by hand');
    const { report } = await blocking(repo);
    const rules = new Set(['errors-come-from-builders', 'catches-say-why']);
    const found = report.findings.filter((f) => f.rule !== null && rules.has(f.rule)).map((f) => `${f.file}:${f.line ?? ''} ${f.rule} ${f.message}`);
    const fix = 'use the error, or say why it may go in a comment inside the catch or on the line above its statement';
    assert.deepEqual(found.sort(), [
      'src/steps/opening/by-hand.ts:1 errors-come-from-builders writes the error no-git by hand; build it with errorItem or the builder of its code in src/core/report/errors.ts',
      'src/steps/opening/by-hand.ts:2 errors-come-from-builders writes a next step that runs a command by hand; build it with thenRun, thenCheck, thenAgain or andThen of src/core/report/next-steps.ts',
      `src/steps/opening/by-hand.ts:7 catches-say-why catches an error and drops it without a word; ${fix}`,
      `src/steps/opening/by-hand.ts:11 catches-say-why drops the failure of a promise without a word; ${fix}`,
      'src/steps/opening/by-hand.ts:21 errors-come-from-builders writes an error whose code comes from a value by hand; build it with errorItem or the builder of its code in src/core/report/errors.ts',
      `src/steps/opening/by-hand.ts:26 catches-say-why catches an error and drops it without a word; ${fix}`,
    ].sort());
  });
});

function sourceTexts(): string[] {
  return readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' }).filter((path) => path.endsWith('.ts')).map((path) => read(ROOT, join('src', path)));
}

// How often the code of src/ holds the text, the places that define a function of that name left out.
function uses(texts: string[], text: string): number {
  return texts.reduce((sum, source) => sum + source.replaceAll(`function ${text}`, '').split(text).length - 1, 0);
}

function holder(texts: string[], text: string): string {
  const [only, ...others] = texts.filter((source) => source.includes(text));
  assert.ok(only !== undefined && others.length === 0, `${text} stands in ${others.length + (only === undefined ? 0 : 1)} files of src/`);
  return only;
}

test('question 160: a step of check ends the run by throwing, so no step hands errors back beside its result', () => {
  const command = holder(sourceTexts(), 'export async function check(');
  assert.ok(command.includes('throw new Stop('));
  assert.deepEqual(command.split('\n').filter((line) => /return \{ errors\b|'errors' in|\| \{ errors: ErrorItem\[\] \}>/.test(line)), []);
});

test('question 160: the key of a verdict, the prompt of a review and the types of a file are each worked out in one place, which every command calls', () => {
  const texts = sourceTexts();
  assert.deepEqual(Object.fromEntries(['reviewKey(', 'buildPrompt(', '.content.test('].map((text) => [text, uses(texts, text)])), { 'reviewKey(': 1, 'buildPrompt(': 1, '.content.test(': 1 });
  for (const name of ['check', 'tryRule', 'explain']) assert.match(holder(texts, `export async function ${name}(`), /\breviewOf\(/, name);
  assert.match(holder(texts, 'export function typeFiles('), /\bwalkPath\(law\.types, path, text\)/);
  assert.match(holder(texts, 'export async function explain('), /\bwalkPath\(ctx\.law\.types, path, text\)/);
});

test('question 160: judge takes what the run judges and what it found, and one line of it decides the severity of a finding', () => {
  const text = holder(sourceTexts(), 'function judge(');
  const judged = text.slice(text.indexOf('function judge('));
  assert.equal(/^function judge\(([^)]*)\)/.exec(judged)![1]!.split(',').length, 2);
  assert.equal(judged.split("'error' : 'warning'").length - 1 + (judged.split("'warning' : 'error'").length - 1), 1);
});

test('question 160: no provider imports a module that imports it back, and a ring planted among the providers is found (control)', async () => {
  await inTemp(async (dir) => {
    const repo = cloneOfHead(dir);
    const rule = 'no-import-cycles';
    const { rules } = parse(read(repo, '.lawcheck/law.yaml')) as { rules: Record<string, unknown> };
    for (const name of readdirSync(join(repo, '.lawcheck/rules'))) if (name !== 'lib' && name !== `${rule}.mjs`) rmSync(join(repo, '.lawcheck/rules', name));
    write(repo, '.lawcheck/law.yaml', stringify({ lawcheck: '0.1.0', rules: { [rule]: rules[rule] }, types: { provider: { paths: ['src/providers/**', 'src/adapters/providers/**'], rules: [rule] } } }));
    const rings = async (message: string): Promise<string[]> => {
      git(repo, 'add', '-A');
      git(repo, 'commit', '-q', '-m', message);
      const { report } = await blocking(repo);
      return report.findings.map((f) => `${f.file}:${f.line} ${f.rule}`).sort();
    };
    assert.deepEqual(await rings('the providers alone'), []);
    write(repo, 'src/providers/ring.ts', "import { back } from './back.js';\nexport const ring = () => back;\n");
    write(repo, 'src/providers/back.ts', "import { ring } from './ring.js';\nexport const back = () => ring;\n");
    assert.deepEqual(await rings('a ring'), [`src/providers/back.ts:1 ${rule}`, `src/providers/ring.ts:1 ${rule}`]);
  });
});

const COMMANDS = ['check', 'docs', 'doctor', 'explain', 'init', 'prime', 'try'];

// Each entry names where the code lies before and after its move into the folder of its layer, so a move changes nothing here. One type per command: a command may import its own folder and no other command.
function layering(commands: string[]): string {
  const calls = ['src/review.ts', 'src/steps/running/review*.ts', 'src/steps/running/review*/**'];
  const providers = ['src/providers/**', 'src/adapters/providers/**'];
  const runs = ['src/rules.ts', 'src/steps/running/script*.ts', 'src/steps/running/companion*.ts', 'src/adapters/rule-host/**'];
  const contract = ['src/provider.ts', 'src/core/review/provider.ts'];
  const rest = ['**', ...[...calls, ...providers, ...runs, ...contract, `src/{${commands.join(',')}}.ts`, 'src/commands/**'].map((path) => `!${path}`)];
  const types = Object.fromEntries(commands.map((name) => [`command-${name}`, { paths: [`src/${name}.ts`, `src/commands/${name}.ts`, `src/commands/${name}/**`], may_use: [`command-${name}`, 'review', 'providers', 'rule-runs', 'provider-contract', 'rest'] }]));
  return stringify({
    lawcheck: '0.1.0',
    types: {
      ...types,
      review: { paths: calls, may_use: ['review', 'rule-runs', 'provider-contract', 'rest'] },
      providers: { paths: providers, may_use: ['providers', 'provider-contract', 'rest'] },
      'rule-runs': { paths: runs },
      'provider-contract': { paths: contract },
      rest: { paths: rest },
    },
  });
}

async function forbidden(repo: string, law: string, message: string): Promise<string[]> {
  rmSync(join(repo, '.lawcheck/rules'), { recursive: true, force: true });
  write(repo, '.lawcheck/law.yaml', law);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', message);
  const run = await lawcheck(repo, ['check', '--full', '--base', 'HEAD', '--json']);
  assert.equal(run.stderr, '');
  assert.equal(run.code, 0, run.stdout);
  const report = JSON.parse(run.stdout) as Report;
  return report.findings.filter((f) => f.code === 'forbidden-use').map((f) => `${f.file}:${f.line ?? ''} ${f.message}`).sort();
}

test('R-5: no command imports another, the call loop of the reviewer takes the contract of a provider and no provider, and no provider uses the runs of script rules', async () => {
  await inTemp(async (dir) => {
    assert.deepEqual(await forbidden(cloneOfHead(dir), layering(COMMANDS), 'the layers of R-5'), []);
  });
});

test('R-5: control, the same layers find a command that imports a command with either or both in src/commands/, and a use planted in the folders of the call loop and the providers', async () => {
  await inTemp(async (dir) => {
    const repo = cloneOfHead(dir);
    write(repo, 'src/r5old.ts', "import './commands/r5new/own.js';\n");
    write(repo, 'src/commands/r5new/own.ts', 'export const own = 1;\n');
    write(repo, 'src/commands/r5new/beside.ts', "import './own.js';\n");
    write(repo, 'src/commands/r5late/takes-old.ts', "import '../../r5old.js';\n");
    write(repo, 'src/commands/r5late/takes-new.ts', "import '../r5new/own.js';\n");
    write(repo, 'src/adapters/rule-host/r5runs.ts', 'export const runs = 1;\n');
    write(repo, 'src/adapters/providers/r5provider.ts', "import '../rule-host/r5runs.js';\n");
    write(repo, 'src/steps/running/review-r5.ts', "import '../../adapters/providers/r5provider.js';\n");
    const found = await forbidden(repo, layering([...COMMANDS, 'r5old', 'r5new', 'r5late']), 'the layers of R-5 and the uses they forbid');
    assert.deepEqual(found.map((line) => line.split(' ')[0]), [
      'src/adapters/providers/r5provider.ts:1',
      'src/commands/r5late/takes-new.ts:1',
      'src/commands/r5late/takes-old.ts:1',
      'src/r5old.ts:1',
      'src/steps/running/review-r5.ts:1',
    ], found.join('\n'));
  });
});

test('R-81: the runner of script rules has a type of its own, so its using a module of Lawcheck is a forbidden-use', async () => {
  await inTemp(async (dir) => {
    const repo = cloneOfHead(dir);
    const { types } = parse(read(repo, '.lawcheck/law.yaml')) as { types: Record<string, LawType> };
    const runner = git(repo, 'ls-files', 'src').split('\n').find((path) => matchesAny(path, types.source!.types!.runner!.paths));
    assert.ok(runner !== undefined, 'no file of src/ has the type of the runner');
    const used = posix.relative(posix.dirname(runner), 'src/core/law/r81.js');
    write(repo, 'src/core/law/r81.ts', 'export const count = 1;\n');
    write(repo, runner, `import { count } from '${used.startsWith('.') ? used : `./${used}`}';\n${read(repo, runner)}`);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'the runner uses a module of Lawcheck');
    const { found: findings } = await blocking(repo);
    assert.deepEqual(findings.filter((line) => line.includes('[forbidden-use]')), [`${runner}:1 warning[forbidden-use] runner may not use law-model (src/core/law/r81.ts); its may_use is [runner, protocol]`]);
  });
});

test("R-10: a commit that takes the rules off a type of Lawcheck's own law and breaks them passes the check, and the suite guard refuses it until a fresh reviewer's row approves the change of the law", async () => {
  await inTemp(async (dir) => {
    const repo = cloneOfHead(dir);
    for (const name of readdirSync(join(repo, 'tests')).filter((n) => !KEPT_FOR_THE_GUARD.has(n))) rmSync(join(repo, 'tests', name), { recursive: true });
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'the tests left out');
    const law = read(repo, '.lawcheck/law.yaml');
    const widened = law.replace(/(\n {2}build-script:\n(?: {4}.*\n)*?) {4}rules: \[.*\]\n/, '$1    rules: []\n');
    assert.notEqual(widened, law);
    write(repo, '.lawcheck/law.yaml', widened);
    write(repo, 'scripts/sneak.ts', "import { parse } from 'yaml';\nexport const read = parse;\n");
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'the law and the code in one commit');
    const run = await lawcheck(repo, ['check', '--base', 'HEAD~1', '--json']);
    assert.equal(run.stderr, '');
    assert.equal(run.code, 0, run.stdout);
    assert.equal((JSON.parse(run.stdout) as Report).result, 'pass');
    const refused = judge(repo, 'HEAD~1', 'HEAD', loadConfig());
    assert.equal(refused.passed, false, render(refused));
    assert.deepEqual(refused.findings.filter((f) => !f.cleared).map((f) => `${f.kind} ${f.subject}`), ['law-changed .lawcheck/law.yaml']);
    const today = new Date().toISOString().slice(0, 10);
    write(repo, 'tests/weakenings.md', `${read(repo, 'tests/weakenings.md')}| ${today} | .lawcheck/law.yaml | law-changed | build-script keeps no rule | .lawcheck/law.yaml | reviewer the fresh reviewer of this change |\n`);
    git(repo, 'commit', '-q', '-a', '-m', 'the row of the change of the law');
    const cleared = judge(repo, 'HEAD~2', 'HEAD', loadConfig());
    assert.equal(cleared.passed, true, render(cleared));
    assert.deepEqual(cleared.findings.map((f) => `${f.cleared ? 'cleared' : 'refused'} ${f.kind} ${f.subject}`), ['cleared law-changed .lawcheck/law.yaml']);
  });
});
