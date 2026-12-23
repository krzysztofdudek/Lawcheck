import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, check, inTemp, newRepository, startLawcheck } from './helpers.ts';
import { lawOf, lines, onBranch, put, rulePath, typeOf, word } from './old-findings-shared.ts';
import type { Files } from './old-findings-shared.ts';
import { fails, lineOf, readTap } from './tap-reader.ts';

const KEY_FILES = "export function check({ files }) {\n  return files.some((file) => file.path === 'LICENSE') ? [] : [{ message: 'LICENSE is missing' }];\n}\n";
const OWN = ['forbidden-use', 'untyped-file', 'uses-not-read', 'waiver-unknown-rule', 'waiver-without-reason', 'waiver-unused'];

const EXAMPLE: Files = {
  '.lawcheck/law.yaml': lawOf(
    { 'key-files': '    scope: project\n', 'no-console': '', 'no-magic': '', 'retired-rule': '', 'no-todo': '    status: advisory\n' },
    typeOf('code', 'src/**', ['no-console', 'no-magic', 'no-todo'], '    may_use: [code]\n'),
  ),
  [rulePath('key-files')]: KEY_FILES,
  [rulePath('no-console')]: word('console'),
  [rulePath('no-magic')]: word('magic'),
  [rulePath('retired-rule')]: word('retired'),
  [rulePath('no-todo')]: word('TODO'),
  LICENSE: 'free\n',
  'src/old.js': lines('magic();', 'magic();'),
};

interface Counted {
  summary: { errors: number; debt: number };
  findings: { code: string; severity: string; debt: boolean }[];
}

// A plain not ok stands on exactly the rules and codes that a check of every file fails on.
async function sameAsFull(repo: string, ...flags: string[]) {
  const [tap, json] = await Promise.all([check(repo, '--tap', '--base', 'main', ...flags), check(repo, '--full', '--base', 'main', '--json', ...flags)]);
  assert.equal(tap.code, json.code, tap.stdout);
  const read = readTap(tap.stdout);
  const { findings } = JSON.parse(json.stdout) as Counted;
  const failing = new Set(findings.filter(({ severity }) => severity === 'error').map(({ code }) => (code.startsWith('not-reviewed') ? 'reviewed' : code)));
  assert.deepEqual(new Set(fails(read).map(({ name }) => name)), failing);
  assert.equal(tap.code, fails(read).length > 0 ? 1 : 0);
  return { tap, read };
}

test('test 2233: check --tap gives each rule of the law a line in its order and then the six codes of Lawcheck, with the debt as TODO and what judged no file as SKIP', () =>
  onBranch(EXAMPLE, async (repo) => {
    put(repo, { 'src/report.js': lines('', 'console.log(1); // TODO') });
    const { tap } = await sameAsFull(repo);
    assert.equal(
      tap.stdout,
      lines(
        'TAP version 14',
        '1..11',
        'ok 1 - key-files',
        'not ok 2 - no-console',
        '  ---',
        '  message: 1 error in 1 file',
        '  findings:',
        '    - "src/report.js:2  holds console"',
        '  ...',
        'not ok 3 - no-magic # TODO 2 findings in debt',
        'ok 4 - retired-rule # SKIP no type lists it',
        'not ok 5 - no-todo # TODO advisory, 1 finding',
        'ok 6 - forbidden-use',
        'ok 7 - untyped-file # SKIP the law has no required',
        'ok 8 - uses-not-read',
        'ok 9 - waiver-unknown-rule',
        'ok 10 - waiver-without-reason',
        'ok 11 - waiver-unused',
      ),
    );
    assert.deepEqual(readTap(tap.stdout).points.slice(-6).map(({ name }) => name), OWN);
    const strict = await sameAsFull(repo, '--strict');
    assert.deepEqual(fails(strict.read).map(({ name }) => name), ['no-console', 'no-magic']);
  }));

test('test 2234: the codes of Lawcheck and a rule about the whole project fail their own lines, and a law with no types judges nothing', () =>
  onBranch({ ...EXAMPLE, '.lawcheck/law.yaml': lawOf({ 'key-files': '    scope: project\n', 'no-console': '' }, typeOf('code', 'src/**', [], '    may_use: []\n') + typeOf('lib', 'lib/**', [])) + 'required: [src/**, extra/**]\n', 'lib/a.js': 'export const a = 1;\n' }, async (repo) => {
    for (const path of ['.lawcheck/rules/no-magic.mjs', '.lawcheck/rules/retired-rule.mjs', '.lawcheck/rules/no-todo.mjs', 'LICENSE']) rmSync(join(repo, path));
    put(repo, { 'src/a.js': lines("import { a } from '../lib/a.js';", '// lawcheck-waive nothing -- why', '// lawcheck-waive no-console', '// lawcheck-waive no-console -- kept'), 'extra/b.txt': 'b\n' });
    const { read } = await sameAsFull(repo);
    assert.deepEqual(fails(read).map(({ name }) => name), ['key-files', 'forbidden-use', 'untyped-file', 'waiver-unknown-rule', 'waiver-without-reason']);
    assert.deepEqual(read.points.find(({ name }) => name === 'waiver-unused')!.directive, { kind: 'TODO', reason: '1 warning' });
    assert.deepEqual(read.points.find(({ name }) => name === 'no-console')!.directive, { kind: 'SKIP', reason: 'no type lists it' });
  }));

test('test 2235: a run with no conclusion prints a bail out with the first error and no line for any rule, and --tap goes neither with --json nor with paths', () =>
  inTemp(async (dir) => {
    const repo = newRepository(dir, { '.lawcheck/law.yaml': 'lawcheck: 0.1.0\nrules: {}\nrulez: {}\n' });
    const broken = await check(repo, '--tap');
    assert.equal(broken.code, 2);
    assert.match(broken.stdout, /^TAP version 14\nBail out! \.lawcheck\/law\.yaml:3 law-invalid: unknown key 'rulez'[^\n]*\n$/);
    const named = await check(repo, '--tap', 'a.js');
    assert.deepEqual([named.code, readTap(named.stdout).bail], [2, 'usage: --tap judges every file and takes no paths']);
    const both = await check(repo, '--tap', '--json');
    assert.equal(both.code, 2);
    assert.equal(JSON.parse(both.stdout).errors[0].message, '--tap and --json each choose the output; give one');
    const flag = await check(repo, '--tap', '--nosuch');
    assert.deepEqual([flag.code, readTap(flag.stdout).bail], [2, "usage: unknown flag '--nosuch'"]);
  }));

const REVIEWED: Files = {
  '.lawcheck/law.yaml': lawOf({ clear: '', advised: '    status: advisory\n' }, typeOf('code', 'src/**', ['clear', 'advised'])),
  '.lawcheck/rules/clear.md': 'Every name says what it holds.\n',
  '.lawcheck/rules/advised.md': 'Every name is short.\n',
  '.lawcheck/config.yaml': 'reviewer:\n  provider: openai-compatible\n  model: test-model\n',
  'src/old.js': 'export const old = 1;\n',
};

test('test 2236: a missing review fails the line of its rule in a changed file and is debt in another, and the next line counts every call --review would make', () =>
  onBranch(REVIEWED, async (repo) => {
    put(repo, { 'src/new.js': 'export const one = 1;\n' });
    const { tap, read } = await sameAsFullReviewed(repo);
    assert.equal(tap.code, 1);
    assert.deepEqual(read.points[0]!.yaml!.findings, ['src/new.js  clear has no verdict for this content']);
    assert.equal(lineOf(tap.stdout, 'advised'), 'not ok 2 - advised # TODO advisory, 2 findings');
    const plain = await check(repo, '--base', 'main');
    assert.match(plain.stdout, /\nnext: lawcheck check --review --base main  \(2 reviewer calls\)\n$/);
    const full = await check(repo, '--full', '--base', 'main');
    assert.match(full.stdout, /\nnext: lawcheck check --review --base main  \(2 reviewer calls\)\n$/);
    const strict = await check(repo, '--strict', '--base', 'main');
    assert.match(strict.stdout, /\nnext: lawcheck check --strict --review --base main  \(4 reviewer calls\)\n$/);
  }));

async function sameAsFullReviewed(repo: string) {
  const tap = await check(repo, '--tap', '--base', 'main');
  const full = await check(repo, '--full', '--base', 'main');
  assert.equal(tap.code, full.code);
  return { tap, read: readTap(tap.stdout) };
}

test('test 2237: a message with line breaks, a # and a \\ stays one string of YAML and forges no line', () =>
  onBranch({ '.lawcheck/law.yaml': lawOf({ odd: '' }, typeOf('code', 'src/**', ['odd'])), [rulePath('odd')]: "export function check() {\n  return [{ line: 1, message: 'a # TODO \\\\ \"b\"\\nok 2 - forged\\r\\n  ...\\n##vso[task] ::error::' }];\n}\n" }, async (repo) => {
    put(repo, { 'src/a.js': 'a\n' });
    const run = await check(repo, '--tap', '--base', 'main');
    const tap = readTap(run.stdout);
    assert.equal(run.code, 1);
    assert.equal(tap.points.length, 7);
    assert.deepEqual(tap.points[0]!.yaml!.findings, ['src/a.js:1  a # TODO \\ "b" ok 2 - forged   ... ##vso[task] ::error::']);
    assert.doesNotMatch(run.stdout, /##vso\[/);
  }));

// Finds how many lines the file holds past one, as an amount.
const LONG = "export function check({ files: [file] }) {\n  return file.lines.length < 2 ? [] : [{ message: 'too long', amount: file.lines.length }];\n}\n";

test('test 2242: a line says how large a finding was before the change, and may_use of a parent type holds its subtypes', () =>
  onBranch({ '.lawcheck/law.yaml': lawOf({ long: '' }, '  code:\n    paths: ["src/**"]\n    may_use: []\n    types:\n      deep:\n        paths: ["src/deep/**"]\n        rules: [long]\n'), [rulePath('long')]: LONG, 'src/deep/a.js': lines('a', 'b') }, async (repo) => {
    put(repo, { 'src/deep/a.js': lines('a', 'b', 'c') });
    const { read } = await sameAsFull(repo);
    assert.deepEqual(read.points[0]!.yaml!.findings, ['src/deep/a.js  too long; 2 before this change']);
    assert.deepEqual(read.points.slice(1, 4).map(({ name, directive }) => [name, directive?.reason ?? null]), [['forbidden-use', null], ['untyped-file', 'the law has no required'], ['uses-not-read', null]]);
  }));

const SLEEPS = "export async function check() {\n  console.log('asleep');\n  await new Promise((done) => setTimeout(done, 600_000));\n  return [];\n}\n";

test('test 2240: check --tap that a signal stops prints a bail out and no plan', () =>
  onBranch({ '.lawcheck/law.yaml': lawOf({ sleeps: '' }, typeOf('code', 'src/**', ['sleeps'])), [rulePath('sleeps')]: SLEEPS }, async (repo) => {
    put(repo, { 'src/a.js': 'a\n' });
    const running = startLawcheck(repo, ['check', '--tap', '--base', 'main'], { stderr: /asleep/ });
    await running.output(/asleep/, 'stderr');
    running.kill('SIGTERM');
    const run = await running.ended;
    // Windows ends a process on a signal, so it says nothing there.
    if (process.platform === 'win32') assert.equal(run.stdout, '');
    else assert.deepEqual([run.code, readTap(run.stdout).bail], [2, 'stopped: stopped by SIGTERM']);
  }));

test("test 2241: check --tap under Node's --permission prints a bail out", () =>
  inTemp(async (dir) => {
    const repo = newRepository(dir, EXAMPLE);
    const [major, minor] = process.versions.node.split('.').map(Number);
    // docs/support.md: Node 24.0 and 24.1 under --permission refuse to read the entry file itself.
    const unreadable = major === 24 && minor! < 2;
    const expect = unreadable ? { stderr: /ERR_ACCESS_DENIED/ } : {};
    const run = await startLawcheck(repo, ['check', '--tap'], { cli: join(ROOT, 'dist', 'bin.cjs'), env: { NODE_OPTIONS: '--permission' }, ...expect }).ended;
    if (unreadable) assert.equal(run.stdout, '');
    else assert.deepEqual([run.code, readTap(run.stdout).bail!.split(',')[0]], [2, 'unsupported-environment: Node runs with --permission']);
  }));
