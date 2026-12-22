import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { openai, startFake } from '../acceptance/fake-reviewer.ts';
import { platformSkip, ROOT } from '../harness/tool.ts';
import { F, F_PATH, GIT_ENV, inTemp, lawcheck, makeR, makeSample, REVIEWER_CONFIG, write } from '../acceptance/helpers.ts';
import { CODES, entryOf, WHY } from '../../dist/core/report/codes.js';
import type { Code } from '../../dist/core/report/codes.js';
import { codesPage, partsProblems } from './codes-page.ts';
import { type Case, PENDING, REVIEW } from './codes-kit.ts';
import { CASES, LIMIT_CASES, CHANGED, STOPPED, UNREACHED, UNREADABLE, firstCase } from './codes-cases.ts';
import { commandsNamed, documented } from './codes-commands.ts';
import { runCases } from './codes-reproduce.ts';

const GROUPS: Record<string, string[]> = {
  front: ['usage', 'not-initialized', 'already-initialized', 'no-git', 'unsupported-environment'],
  files: ['law-invalid', 'config-invalid', 'rule-missing-file', 'rule-file-without-entry', 'type-overlap'],
  run: ['base-unreachable', 'rule-crashed', 'parser-failed', 'internal', 'link-outside-root', 'path-unsupported', 'runner-failed'],
  reviewer: ['reviewer-not-configured', 'too-many-reviews', 'reviewer-unreachable', 'reviewer-bad-answer', 'not-a-signer', 'not-reviewed', 'too-large-to-review'],
  findings: ['forbidden-use', 'uses-not-read', 'untyped-file', 'waiver-', 'doctor,'],
  lawFrom: ['law-from-unreachable'],
  lawFromPackages: ['law-from-packages'],
};

// Each case runs the tool in a process of its own a few times, and one case after another they were most of the time of these two tests on a loaded machine.
const CASES_AT_ONCE = 6;

const inGroup = (group: string): Case[] => CASES.filter((c) => GROUPS[group]!.some((prefix) => c.id.startsWith(prefix)));

test('check-slice §6: the codes of the cases, of the tool and of the codes page are the same, and every case is in one group', () => {
  const rows = documented();
  assert.equal(rows.length, CODES.size);
  assert.deepEqual([...new Set([...[...CASES, ...LIMIT_CASES, STOPPED].map((c) => c.code), UNREADABLE.code, CHANGED.code, ...UNREACHED.map((u) => u.code)].filter((c) => c !== null))].sort(), [...CODES].sort());
  assert.deepEqual(rows.map((r) => r.code).sort(), [...CODES].sort());
  for (const row of rows) assert.equal(row.why, WHY[row.code], row.code);
  assert.equal(new Set(CASES.map((c) => c.id)).size, CASES.length);
  const placed = Object.keys(GROUPS).flatMap((g) => inGroup(g).map((c) => c.id));
  assert.deepEqual([...placed].sort(), CASES.map((c) => c.id).sort());
});

test('check-slice §6: usage, not-initialized, already-initialized, no-git and unsupported-environment, in text and in JSON, and the commands their next lines name', async () => {
  assert.deepEqual(await runCases(inGroup('front')), []);
});

test('check-slice §6: law-invalid, config-invalid, rule-missing-file, rule-file-without-entry and type-overlap, in text and in JSON, and the commands their next lines name', async () => {
  assert.deepEqual(await runCases(inGroup('files'), CASES_AT_ONCE), []);
});

test('check-slice §6: base-unreachable, rule-crashed, parser-failed, internal, link-outside-root, path-unsupported and runner-failed, in text and in JSON, and the commands their next lines name', async (t) => {
  const noStar = platformSkip('path-unsupported');
  assert.deepEqual(await runCases(inGroup('run').filter((c) => noStar === null || c.id !== 'path-unsupported')), []);
  if (noStar !== null) t.diagnostic(noStar);
});

test('test 1075: law-from-unreachable, in text and in JSON, and its next line', async () => {
  assert.deepEqual(await runCases(inGroup('lawFrom')), []);
});

test('test 1111: law-from-packages, in text and in JSON, and its next line', async () => {
  assert.deepEqual(await runCases(inGroup('lawFromPackages')), []);
});

test('check-slice §6: the reviewer codes, in text and in JSON, and the commands their next lines name', async () => {
  assert.deepEqual(await runCases(inGroup('reviewer')), []);
});

test('check-slice §6: the findings, with their exit codes and the exact text the spec fixes, and the notes of doctor', async () => {
  assert.deepEqual(await runCases(inGroup('findings'), CASES_AT_ONCE), []);
});

test('tests 232, 233, 236, 241 and 277: file-too-large, text-too-large, too-many-findings, file-unwritable and memory-too-large, in text and in JSON, and the commands their next lines name', async () => {
  assert.deepEqual(await runCases(LIMIT_CASES), []);
});

test('test 239: stopped, in text and in JSON, and the command its next line names', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  assert.deepEqual(await runCases([STOPPED]), []);
});

const FINDING_ID = /^(?:S\d+-\d+|R-\d+|U-\d+|T[1-8])$/;

test('R-89: a code no case reaches per push names the finding it waits on and the nightly test that reaches it', () => {
  for (const unreached of UNREACHED) {
    assert.ok(CODES.has(unreached.code), unreached.code);
    assert.match(unreached.finding, FINDING_ID, unreached.code);
    const [file, name] = unreached.test.split(' > ');
    const text = readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
    assert.ok(text.includes(`test('${name}'`), unreached.test);
    assert.ok(text.includes(unreached.code), `${file} reaches no ${unreached.code}`);
  }
});

test('check-slice §6: file-unreadable, in text and in JSON, and its next line gets further', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  assert.deepEqual(await runCases([UNREADABLE]), []);
});

test('test 1643: file-changed, in text and in JSON, and its next line gets further', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  assert.deepEqual(await runCases([CHANGED]), []);
});

test('R-56: every command a next line names is read with its flags and arguments, and an unknown one fails', async () => {
  const ran = ['check', '--base', 'main'];
  assert.deepEqual(commandsNamed('fix .lawcheck/law.yaml, then run lawcheck check', ran), { commands: [['check']] });
  assert.deepEqual(commandsNamed('run lawcheck check as its usage line says: lawcheck check --help', ['check', '--nope']), { commands: [['check'], ['check', '--help']] });
  assert.deepEqual(commandsNamed('lawcheck check --review --base main  (1 reviewer call)', ['check']), { commands: [['check', '--review', '--base', 'main']] });
  assert.deepEqual(commandsNamed('fix .lawcheck/law.yaml, then run lawcheck explain again', ['explain', 'x']), { commands: [['explain', 'x']] });
  assert.deepEqual(commandsNamed('run the same command again; what was answered is kept', ran), { commands: [ran] });
  assert.deepEqual(commandsNamed('pass --base with a branch or a commit that exists here', ran), { commands: [ran], base: true });
  assert.deepEqual(commandsNamed('lawcheck docs languages', ['doctor']), { commands: [['docs', 'languages']] });
  assert.deepEqual(commandsNamed('run lawcheck check (--full, --base main), or lawcheck explain src/core/price.ts, then lawcheck doctor', ran), {
    commands: [['check', '--full', '--base', 'main'], ['explain', 'src/core/price.ts'], ['doctor']],
  });
  assert.deepEqual(commandsNamed('run lawcheck check, --full', ran), { commands: [['check', '--full']] });
  assert.equal(commandsNamed('fix src/core/discount.ts:2', ran), null);
  assert.equal(commandsNamed('reinstall Lawcheck; a grammar it ships cannot be loaded', ran), null);
  assert.equal(commandsNamed('write .lawcheck/law.yaml, then run lawcheck-waive', ran), null);
  for (const line of ['then run lawcheck frobnicate', 'run lawcheck check, then lawcheck frobnicate', 'then run lawcheck check --base', 'then run lawcheck explain <path>']) {
    assert.ok('problem' in (commandsNamed(line, ran) as object), line);
  }
  for (const line of ['then run lawcheck check --nope', 'run lawcheck check (--nope)', 'run lawcheck check, then lawcheck init --nope']) {
    const named = commandsNamed(line, ran) as { commands: string[][] };
    const unknown = named.commands.find((c) => c.includes('--nope'))!;
    assert.ok(unknown !== undefined, line);
    const run = await inTemp((dir) => lawcheck(makeSample(dir), unknown));
    assert.equal(run.code, 2, line);
    assert.ok(run.stdout.includes('error[usage]'), line);
  }
});

test('R-55: every pending next line names its case, code, exact command and the finding it waits on', () => {
  for (const pending of PENDING) {
    assert.deepEqual(Object.keys(pending).sort(), ['case', 'code', 'command', 'finding']);
    assert.match(pending.finding, FINDING_ID, pending.case);
    assert.ok(CASES.some((c) => c.id === pending.case && c.code === pending.code), `${pending.case} with the code ${pending.code}`);
  }
  assert.equal(new Set(PENDING.map((p) => p.case)).size, PENDING.length);
});

test('test 580: every code has its heading on docs/codes.md, with Meaning, Typical cause, Fix and Example in that order, and the Example a block that opens with its command', () => {
  assert.deepEqual(partsProblems(codesPage(), CODES), []);
});

test('test 1525: the table of the codes gives every code the kind that docs/codes.md gives it', () => {
  const page = Object.fromEntries([...codesPage().matchAll(/^\| `([a-z-]+)` \| ([^|]+) \|/gm)].map((m) => [m[1]!, m[2]!]));
  assert.deepEqual(Object.fromEntries([...CODES].map((code) => [code, entryOf(code as Code).kind])), page);
});

// The folders of src/core/ that the table needs, each copy with one code planted in it and one error that names a code.
const PLANTED: Record<string, { entry: string; error: string; refused: RegExp | null }> = {
  whole: { entry: "kind: 'exit 2', why: 'w', next: () => 'n'", error: 'planted', refused: null },
  'no-kind': { entry: "why: 'w', next: () => 'n'", error: 'usage', refused: /codes\.ts.*'kind' is missing/ },
  'no-why': { entry: "kind: 'exit 2', next: () => 'n'", error: 'usage', refused: /codes\.ts.*'why' is missing/ },
  'no-next': { entry: "kind: 'exit 2', why: 'w'", error: 'usage', refused: /codes\.ts.*'next' is missing/ },
  'finding-as-error': { entry: "kind: 'finding', why: 'w', next: () => 'n'", error: 'planted', refused: /planted\.ts.*'"planted"' is not assignable/ },
};

test('test 1526: a code without its kind, its why or its next step does not compile, nor does an error with the code of a finding, and a whole entry compiles (control)', async () => {
  await inTemp(async (dir) => {
    for (const [name, { entry, error }] of Object.entries(PLANTED)) {
      for (const layer of ['report', 'text']) cpSync(join(ROOT, 'src/core', layer), join(dir, name, layer), { recursive: true });
      const path = join(dir, name, 'report/codes.ts');
      const table = readFileSync(path, 'utf8');
      const open = 'const CODE_TABLE = {\n';
      assert.equal(table.split(open).length, 2);
      writeFileSync(path, table.replace(open, () => `${open}  planted: { ${entry} },\n`));
      writeFileSync(join(dir, name, 'report/planted.ts'), `import type { ErrorItem } from './shapes.js';\n\nexport const error: ErrorItem = { code: '${error}', file: null, line: null, message: 'm' };\n`);
    }
    const { compilerOptions } = JSON.parse(readFileSync(join(ROOT, 'tsconfig.json'), 'utf8')) as { compilerOptions: object };
    const options = { ...compilerOptions, rootDir: '.', noEmit: true, typeRoots: [join(ROOT, 'node_modules/@types')] };
    writeFileSync(join(dir, 'package.json'), '{ "type": "module" }\n');
    writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: options, include: ['**/*.ts'] }));
    const tsc = spawnSync(process.execPath, [join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', dir, '--pretty', 'false'], { cwd: dir, encoding: 'utf8' });
    const errors = tsc.stdout.split('\n').filter((line) => /^\S.*: error TS/.test(line));
    for (const [name, { refused }] of Object.entries(PLANTED)) {
      const own = errors.filter((line) => line.startsWith(`${name}/`));
      if (refused === null) assert.deepEqual(own, [], name);
      else assert.ok(own.some((line) => refused.test(line)), `${name}: ${tsc.stdout}`);
    }
  });
});

test('test 581: the rail of test 580 names a code whose Fix is taken out, and a code whose Example has no block (control)', () => {
  const page = codesPage();
  const section = page.indexOf('## law-invalid\n');
  const fix = page.indexOf('**Fix**', section);
  const example = page.indexOf('**Example**', section);
  const noFix = page.slice(0, fix) + page.slice(example);
  assert.deepEqual(partsProblems(noFix, ['usage', 'law-invalid', 'config-invalid']), ['law-invalid: the parts are Meaning, Typical cause, Example, and they must be Meaning, Typical cause, Fix, Example, in that order']);
  const block = page.indexOf('```text', example);
  const noBlock = page.slice(0, block) + page.slice(page.indexOf('```\n', block + 1) + 4);
  assert.deepEqual(partsProblems(noBlock, ['law-invalid']), ['law-invalid: the Example is no text block that opens with a $ lawcheck command']);
});

test('test 582: the Example of every code is the output of its first case here, or of the nightly test that reaches the code', () => {
  for (const code of CODES) {
    const unreached = UNREACHED.find((u) => u.code === code);
    if (unreached === undefined) {
      assert.ok(firstCase(code) !== undefined, code);
      continue;
    }
    const [file, name] = unreached.test.split(' > ');
    const text = readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
    const body = text.slice(text.indexOf(`test('${name}'`), text.indexOf('\ntest(', text.indexOf(`test('${name}'`) + 1));
    assert.equal(comparisonProblem(body, code), null, unreached.test);
  }
  assert.match(comparisonProblem("  if (cores >= 3) assert.equal(shownRun(argv, out, s), exampleOf(codesPage(), 'rules-too-slow'));\n", 'rules-too-slow')!, /under a condition/);
});

function comparisonProblem(body: string, code: string): string | null {
  const line = body.split('\n').find((l) => l.includes(`exampleOf(codesPage(), '${code}')`));
  if (line === undefined) return `compares no output with the Example of ${code}`;
  return /^\s*assert\.equal\(shownRun\(/.test(line) ? null : `compares the Example of ${code} under a condition: ${line.trim()}`;
}

const USERS_STEPS = [/\.lawcheck\/config\.yaml/, /\bset runner\b/, /\breviewer\.(provider|model|timeout)\b/, /\.lawcheck\/verdicts/, /--again\b/, /max_calls|--max-calls/, /max_chars/, /lawcheck-waive|\bwaiver/, /out of the law|off a type/, /\bwiden/];

const LEFT_TO_USER = /\bask the user\b|\bthe user's decision\b/;

test("R-35: every next line that names a step the primer leaves to the user asks the user to take it", async () => {
  const fake = await startFake();
  try {
    await inTemp(async (dir) => {
      const env = { LAWCHECK_REVIEWER_ENDPOINT: fake.url };
      const calls = { stderr: /^(lawcheck: [^\n]*\n)*$/ };
      const runs: [string, () => Promise<{ stdout: string }>][] = [];
      const r = makeR(join(dir, 'r'));
      write(r, F_PATH, F);
      const unset = makeR(join(dir, 'unset'));
      write(unset, F_PATH, F);
      rmSync(join(unset, '.lawcheck/config.yaml'));
      runs.push(['check, no reviewer set', () => lawcheck(unset, ['check', '--base', 'main'])]);
      runs.push(['check --review, no reviewer set', () => lawcheck(unset, ['check', ...REVIEW])]);
      runs.push(['try, no reviewer set', () => lawcheck(unset, ['try', 'clear-errors', F_PATH])]);
      runs.push(['doctor, no reviewer set', () => lawcheck(unset, ['doctor', '--base', 'main'])]);
      runs.push(['doctor --reviewer, no reviewer set', () => lawcheck(unset, ['doctor', '--base', 'main', '--reviewer'])]);
      const missing = makeSample(join(dir, 'missing'));
      rmSync(join(missing, '.lawcheck/rules/no-console.mjs'));
      runs.push(['rule-missing-file', () => lawcheck(missing, ['check', '--base', 'main'])]);
      const invalid = makeSample(join(dir, 'invalid'));
      write(invalid, '.lawcheck/config.yaml', 'bogus: 1\n');
      runs.push(['config-invalid', () => lawcheck(invalid, ['check', '--base', 'main'])]);
      const runner = makeSample(join(dir, 'runner'));
      write(runner, '.lawcheck/config.yaml', 'runner: pnpm\n');
      const noPnpm = GIT_ENV.PATH!.split(delimiter).filter((d) => !existsSync(join(d, process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'))).join(delimiter);
      runs.push(['doctor, the runner has no program', () => lawcheck(runner, ['doctor', '--base', 'main'], { PATH: noPnpm })]);
      runs.push(['doctor --reviewer, the model answers fail', async () => {
        fake.respond = () => openai('{"verdict": "fail", "findings": [{"line": null, "message": "m"}]}');
        return lawcheck(r, ['doctor', '--base', 'main', '--reviewer'], env, { expect: calls });
      }]);
      runs.push(['check --review, the model is not found', async () => {
        fake.respond = () => ({ status: 404, body: '{"error": {"message": "no such model"}}' });
        return lawcheck(r, ['check', ...REVIEW], env, { expect: calls });
      }]);
      runs.push(['check --review, the reviewer does not answer in time', async () => {
        write(r, '.lawcheck/config.yaml', `${REVIEWER_CONFIG}  timeout: 1\n`);
        fake.respond = () => ({ hang: true });
        return lawcheck(r, ['check', ...REVIEW], env, { expect: calls });
      }]);
      const handed: string[] = [];
      for (const [name, run] of runs) {
        const lines = (await run()).stdout.split('\n').map((line) => line.trimStart()).filter((line) => line.startsWith('next: '));
        const steps = lines.filter((line) => USERS_STEPS.some((step) => step.test(line)));
        assert.ok(steps.length > 0, `${name}: no next line names a step of the user: ${lines.join(' | ')}`);
        for (const line of steps) if (!LEFT_TO_USER.test(line)) handed.push(`${name}: ${line}`);
      }
      assert.deepEqual(handed, []);
    });
  } finally {
    await fake.close();
  }
});
