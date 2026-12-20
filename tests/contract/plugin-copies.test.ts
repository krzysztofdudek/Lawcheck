import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { devNull } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { git, inTemp, newRepository, ROOT, write } from '../acceptance/helpers.ts';
import * as change from '../../dist/adapters/git/change.js';
import { GitFailed } from '../../dist/core/doors/git.js';
import { splitZ } from '../../dist/adapters/git/git.js';
import * as questions from '../../dist/adapters/git/questions.js';
import { killGroup } from '../../dist/adapters/processes/end-program.js';
import { absoluteEntry, absolutePath, findProgram, variableOf } from '../../dist/adapters/processes/find-program.js';
import * as starts from '../../dist/adapters/processes/start-program.js';
import * as limits from '../../dist/core/report/limits.js';
import { CONFIG, LAW, LOCAL, RULES_DIR, touchesLaw } from '../../dist/core/report/paths.js';
import * as runners from '../../dist/core/settings/runners.js';
import { plain } from '../../dist/core/text/escapes.js';
import { firstLine as toolFirstLine, splitLines } from '../../dist/core/text/lines.js';
import * as names from '../../dist/core/text/names.js';
import { comparePaths } from '../../dist/core/text/order.js';
import { renderReport } from '../../dist/output/check.js';
import { addedWaiversLine } from '../../dist/output/check-notes.js';
import { renderErrors } from '../../dist/output/errors.js';
import { NO_REVIEWER } from '../../dist/output/prime.js';
import { findRoot } from '../../dist/steps/opening/root.js';
import { git as toolGit, tools } from '../../dist/thread.js';
import { addedWaivers, MARKER, parseWaivers } from '../../dist/core/waivers/waivers.js';
import { Deadline } from '../../plugin/hooks/lib/deadline.mjs';
import * as hookLawcheck from '../../plugin/hooks/lib/lawcheck.mjs';
import { badRunner, PRIME_NO_REVIEWER } from '../../plugin/hooks/lib/messages.mjs';
import * as hookNames from '../../plugin/hooks/lib/names.mjs';
import * as hookPrograms from '../../plugin/hooks/lib/programs.mjs';
import * as hookRepository from '../../plugin/hooks/lib/repository.mjs';
import * as hookSnapshot from '../../plugin/hooks/lib/snapshot.mjs';
import { firstLine, plainText } from '../../plugin/hooks/lib/text.mjs';
import * as hookTurn from '../../plugin/hooks/lib/turn.mjs';

interface Difference {
  why: string;
  given: unknown[];
  hook: unknown;
  tool: unknown;
}

// One piece of the tool that the plugin, which ships without it, holds a copy of. Each given list is the arguments of one call; a piece that is a value takes the one call with no arguments.
interface Copy {
  piece: string;
  hook: (...given: never[]) => unknown;
  tool: (...given: never[]) => unknown;
  equal: unknown[][];
  differs?: Difference[];
}

const WINDOWS = process.platform === 'win32';
const ONCE = [[]];
const TEXTS = ['', 'plain', 'a b', 'ż€😀', 'a\\b', 'a\\\\b', 'tab\tand\rreturn', '\x00\x07\x1b[2K\x7f\x9f', '\u2028\u2029\u202e\ufeff\u00ad', 'join\u200c\u200der', '\u{e0001}', '"quoted"'];
const BYTES = [...TEXTS, 'line\nbreak'].map((text) => Buffer.from(text)).concat([[0x80], [0xc1, 0x80], [0xc2], [0xc2, 0x80], [0xdf, 0xbf], [0xe0, 0x9f, 0x80], [0xe0, 0xa0, 0x80], [0xec, 0xbf, 0xbf], [0xed, 0x9f, 0xbf], [0xed, 0xa0, 0x80], [0xee, 0x80, 0x80], [0xe1, 0x80], [0xf0, 0x8f, 0x80, 0x80], [0xf0, 0x90, 0x80, 0x80], [0xf3, 0xbf, 0xbf, 0xbf], [0xf3, 0xbf, 0xbf, 0x41], [0xf4, 0x8f, 0xbf, 0xbf], [0xf4, 0x90, 0x80, 0x80], [0xf5, 0x80, 0x80, 0x80]].map((bytes) => Buffer.from(bytes)));
const ESCAPED = ['plain', 'a\\\\b', 'a\\nb\\rc\\td', '\\x41\\xff', '\\u0041\\ud83d\\ude00', '\\q', '\\x4', '\\u12', 'end\\'];
const ENTRIES = ['', '.', 'node_modules/.bin', '/usr/bin', '"/usr/bin"', 'C:\\Tools', '"C:\\Tools"', '"'];
const CONFIGS = ['', 'runner: pnpm\n', '\uFEFFrunner: pnpm\n', 'runner:  yarn \t# why\r\nrunner: bun\r\n', 'runner: a#b', 'runner:\tnpx', ' runner: npx\n', 'reviewer:\n  runner: npx\n', 'runner:\n', 'runner: "npx"'];
const ARGUMENTS = ['', 'a', 'a b', 'a"b', 'a\\"b', 'a\\', '%PATH%', '^&|<>()!', './src/ż.ts'];

const PATHS = ['b.ts', 'a.ts', 'a/b.ts', 'Z.ts', 'ż.ts', '€', '😀', '\uffee', 'a b'];
const NODE_FOLDER = dirname(process.execPath);
const DEADLINE = new Deadline(60);

const filtered = (filter: (env: Record<string, string>) => void) => (path: string) => {
  const env = { PATH: path, Path: path, OTHER: path };
  filter(env);
  return env;
};

const ANY_CASE = 'a fault: outside Windows path and Path are other variables than PATH, and the hook takes the first of them it finds';

// The values both texts name after the word takes.
const taken = (text: string) => /takes (.*? or \w+)/.exec(text)?.[1];
// How many waivers a message about seven names, and how many it counts as the rest.
const shownOf = (text: string) => [text.match(/ at w\d/g)?.length, /and (\d+) more/.exec(text)?.[1]];
const SEVEN = Array.from({ length: 7 }, (_, i) => ({ path: `w${i}`, file: `w${i}`, line: 1, rule: 'r', reason: 'why', added: true }));

const COPIES: Copy[] = [
  { piece: 'nameOf', hook: hookNames.nameOf, tool: names.nameOf, equal: BYTES.map((bytes) => [bytes]) },
  { piece: 'bytesOfName', hook: hookNames.bytesOfName, tool: names.bytesOfName, equal: [...TEXTS, ...ESCAPED].map((name) => [name]) },
  { piece: 'onDisk', hook: hookNames.onDisk, tool: names.onDisk, equal: [...TEXTS, ...ESCAPED].map((name) => ['/root', name]) },
  { piece: 'quotedLine', hook: hookNames.quotedLine, tool: names.quotedLine, equal: BYTES.flatMap((bytes) => [['', bytes], ['pre "fix"/', bytes]]) },
  {
    piece: 'plainText',
    hook: plainText,
    tool: plain,
    equal: TEXTS.map((text) => [text]),
    differs: [{ why: 'the hook gives it one line at a time, so it leaves a line break as it is', given: ['a\nb'], hook: 'a\nb', tool: 'a\\nb' }],
  },
  {
    piece: 'firstLine',
    hook: firstLine,
    tool: toolFirstLine,
    equal: [...TEXTS, 'a\nb', '\na', new Error('x').message].map((text) => [text]),
    differs: [{ why: 'the hook ends a line at the line feed alone, and plainText then writes the carriage return as \\r', given: ['a\r\nb'], hook: 'a\r', tool: 'a' }],
  },
  { piece: 'RUNNERS', hook: () => hookRepository.RUNNERS, tool: () => runners.RUNNER_COMMANDS, equal: ONCE },
  { piece: 'badRunner', hook: () => taken(badRunner('x')), tool: () => taken(runners.unknownRunner('x')), equal: ONCE },
  { piece: 'runnerValue', hook: hookRepository.runnerValue, tool: runners.runnerOf, equal: CONFIGS.map((text) => [text]) },
  { piece: 'CONFIG_BYTES', hook: () => hookRepository.CONFIG_BYTES, tool: () => limits.CONFIG_BYTES, equal: ONCE },
  {
    piece: 'variableOf',
    hook: hookPrograms.variableOf,
    tool: variableOf,
    equal: [[{ PATH: 'a' }, 'PATH'], [{ OTHER: 'a' }, 'PATH'], [{}, 'PATH'], ...(WINDOWS ? [[{ Path: 'a' }, 'PATH']] : [])],
    differs: WINDOWS ? [] : [{ why: ANY_CASE, given: [{ Path: 'a' }, 'PATH'], hook: 'a', tool: undefined }],
  },
  { piece: 'absoluteEntry', hook: hookPrograms.absoluteEntry, tool: (dir: string) => absoluteEntry(dir, WINDOWS), equal: ENTRIES.map((dir) => [dir]) },
  { piece: 'absolutePath', hook: filtered(hookPrograms.absolutePath), tool: filtered(absolutePath), equal: [...ENTRIES, ENTRIES.join(delimiter)].map((path) => [path]) },
  {
    piece: 'findProgram',
    hook: hookPrograms.findProgram,
    tool: findProgram,
    equal: [['node', process.env], ['no-such-program', process.env], ['node', {}], ['node', { PATH: '.' }], ['node', { PATH: ['', '.', NODE_FOLDER].join(delimiter) }]],
    differs: WINDOWS ? [] : [{ why: ANY_CASE, given: ['node', { path: '/nowhere', PATH: NODE_FOLDER }], hook: null, tool: join(NODE_FOLDER, 'node') }],
  },
  { piece: 'systemProgram', hook: () => hookPrograms.systemProgram('WindowsPowerShell\\v1.0\\powershell.exe'), tool: () => starts.powershell(process.env), equal: ONCE },
  { piece: 'NO_CURRENT_FOLDER', hook: () => hookPrograms.NO_CURRENT_FOLDER, tool: () => starts.NO_CURRENT_FOLDER, equal: ONCE },
  { piece: 'cmdArgument', hook: hookPrograms.cmdArgument, tool: starts.cmdArgument, equal: ARGUMENTS.map((argument) => [argument]) },
  { piece: 'cmdLine', hook: hookPrograms.cmdLine, tool: starts.cmdLine, equal: [['C:/Program Files/lawcheck.cmd', ARGUMENTS], ['C:\\a&b\\x.bat', []]] },
  { piece: 'MARKER', hook: () => hookTurn.MARKER, tool: () => MARKER, equal: ONCE },
  { piece: 'LARGEST', hook: () => hookTurn.LARGEST, tool: () => limits.FILE_TEXT_BYTES, equal: ONCE },
  { piece: 'OWN', hook: () => hookSnapshot.OWN, tool: () => `${LOCAL}/`, equal: ONCE },
  { piece: 'isLaw', hook: hookTurn.isLaw, tool: touchesLaw, equal: [[LAW], [CONFIG], [`${RULES_DIR}a.mjs`], [`${RULES_DIR}lib/a.mjs`], ['.lawcheck/rules'], ['.lawcheck/config.local.yaml'], ['.lawcheck/verdicts'], ['.lawcheck/.local/a'], ['a/.lawcheck/law.yaml'], ['src/a.ts']] },
  { piece: 'SHOWN', hook: () => shownOf(hookTurn.turnMessage({ waivers: SEVEN, law: [], gone: [] })), tool: () => shownOf(addedWaiversLine(SEVEN as never, (text) => text)!), equal: ONCE },
  { piece: 'splitZ', hook: hookSnapshot.splitZ, tool: splitZ, equal: [...BYTES, Buffer.concat(BYTES.flatMap((bytes) => [bytes, Buffer.from([0])])), Buffer.from('a\0\0b\0c')].map((bytes) => [bytes]) },
  { piece: 'comparePaths', hook: () => hookSnapshot.changedInTurn('', null, { files: Object.fromEntries(PATHS.map((path) => [path, '-'])) }, DEADLINE), tool: () => [...PATHS].sort(comparePaths), equal: ONCE },
  // The hook knows the line by its start alone.
  { piece: 'PRIME_NO_REVIEWER', hook: () => PRIME_NO_REVIEWER, tool: () => NO_REVIEWER.slice(0, PRIME_NO_REVIEWER.length), equal: ONCE },
  {
    piece: 'ANSWERS',
    hook: () => hookLawcheck.ANSWERS,
    tool: () => {
      const run = { mode: 'full', base: null, changed: 1, debt: [], waivers: [] } as const;
      const finding = { code: 'r', rule: 'r', severity: 'error', debt: false, file: 'a.ts', type: 't', message: 'm', why: 'w' } as never;
      const printing = { json: false, hide: (text: string) => text };
      const printed = [renderReport({ ...run, findings: [] }, printing), renderReport({ ...run, findings: [finding] }, printing), renderErrors([{ code: 'usage', file: null, line: null, message: 'x' }], { ...printing, command: 'check' })];
      return printed.map((text) => /^lawcheck: [A-Z]+ {2}/.exec(text)?.[0]);
    },
    equal: ONCE,
  },
];

interface Row {
  piece: string;
  hook: (root: string) => unknown;
  tool: (root: string) => unknown;
  differs?: { why: string; hook: unknown; tool: unknown };
}

const hookGit = (root: string, ...args: string[]): { stdout: Buffer } => hookSnapshot.git(hookSnapshot.repositoryAt(root, DEADLINE), args);
const printedBy = (...args: string[]) => ({ hook: (root: string) => hookGit(root, ...args).stdout.toString('utf8'), tool: (root: string) => toolGit.run(root, args).stdout.toString('utf8') });
const PROGRAMS_OF_GIT = ['core.fsmonitor', 'core.hooksPath', 'diff.external', 'filter.own.clean', 'filter.own.required'];
const settingsBy = (run: (root: string, ...args: string[]) => { stdout: Buffer }) => (root: string) => PROGRAMS_OF_GIT.map((key) => run(root, 'config', '--get', key).stdout.toString('utf8').trimEnd());

const pathsOf = (root: string) => Object.keys(hookSnapshot.snapshot(root, DEADLINE).files).sort();
const WAIVED = `// ${MARKER} no-x -- why`;
const asked = (before: string, now: string) => ({
  hook: (root: string) => {
    write(root, 'w.ts', before);
    const listed = { 'w.ts': 'an id' };
    const state = { head: null, files: listed, marks: hookTurn.marksAtStart(root, listed) };
    write(root, 'w.ts', now);
    return hookTurn.turnChanges(root, state, ['w.ts'], DEADLINE).waivers.map(({ line, rule }: { line: number; rule: string }) => `${line} ${rule}`);
  },
  tool: () => {
    const [old, fresh] = [before, now].map((text) => ({ lines: splitLines(text), waivers: parseWaivers(splitLines(text), new Set(['no-x', 'no-y'])).waivers }));
    return [...addedWaivers(fresh!.waivers, fresh!.lines, old!.waivers, old!.lines)].map(({ line, rule }) => `${line} ${rule}`);
  },
});

// The copies that ask git or read a file. Each row runs in the folder it stands under.
const IN_REPOSITORY: Record<'work' | 'unborn' | 'outside', Row[]> = {
  work: [
    { piece: 'gitProgram', ...printedBy('--exec-path') },
    { piece: 'git, the locks it takes', ...printedBy('-c', 'alias.locks=!echo "locks $GIT_OPTIONAL_LOCKS"', 'locks') },
    {
      piece: "git, the programs a repository's config names",
      hook: settingsBy(hookGit),
      tool: settingsBy((root, ...args) => toolGit.run(root, args)),
      differs: {
        why: 'the hook compares the ids of files with those git stores, so git has to run the filters of the repository; the others stay on without such a reason',
        hook: ['a-monitor', 'some-hooks', 'a-diff', 'a-filter', 'true'],
        tool: ['', devNull, '', '', 'false'],
      },
    },
    { piece: 'headOf', hook: (root) => hookSnapshot.snapshot(root, DEADLINE).head, tool: (root) => questions.resolveCommit(toolGit, root, 'HEAD') },
    {
      piece: 'pathsIn, with a commit',
      hook: pathsOf,
      tool: (root) => change.changedPaths(toolGit, root, 'HEAD').sort(),
      differs: { why: 'a fault: the hook does not see an edit of a file that git was told to take as unchanged', hook: ['a.ts', 'gone.ts', 'new ż.ts'], tool: ['a.ts', 'gone.ts', 'hidden.ts', 'new ż.ts'] },
    },
    { piece: 'marksOf, a waiver that comes in', ...asked('a\n', `a\n${WAIVED}\n`) },
    { piece: 'marksOf, a waiver that moves', ...asked(`${WAIVED}\na\n`, `a\n\n${WAIVED}\n`) },
    { piece: 'marksOf, a second waiver like the first', ...asked(`${WAIVED}\n`, `${WAIVED}\n${WAIVED}\n`) },
    { piece: 'marksOf, another reason', ...asked(`${WAIVED}\n`, `${WAIVED} not\r\n`) },
    { piece: 'marksOf, another line of code', ...asked(`a ${WAIVED}\n`, `b ${WAIVED}\r\n`) },
    {
      piece: 'marksOf, a waiver the tool refuses',
      ...asked('', `// ${MARKER} no-x\n// ${MARKER}\n`),
      differs: { why: 'the hook names every marker of the turn, since it does not know the rules of the law', hook: ['1 no-x', '2 null'], tool: [] },
    },
  ],
  unborn: [
    { piece: 'headOf, with no commit', hook: (root) => hookSnapshot.snapshot(root, DEADLINE).head, tool: (root) => questions.resolveCommit(toolGit, root, 'HEAD') },
    { piece: 'pathsIn, with no commit', hook: pathsOf, tool: (root) => [...questions.listedPaths(toolGit, root)].sort() },
  ],
  outside: [
    {
      piece: 'firstOf',
      hook: (root) => /: (.*)/.exec(hookSnapshot.snapshot(root, DEADLINE).problem)?.[1],
      tool: (root) => {
        try {
          return questions.workTreeTop(toolGit, root);
        } catch (error) {
          return (error as GitFailed).printed;
        }
      },
    },
  ],
};

function workTree(dir: string): string {
  const repo = newRepository(dir, { 'top.ts': '', 'below/a.ts': 'a\n', 'below/gone.ts': '', 'below/same.ts': '', 'below/hidden.ts': '', 'below/.gitignore': 'ignored.ts\nw.ts\n' });
  git(repo, 'update-index', '--assume-unchanged', 'below/hidden.ts');
  for (const path of ['top.ts', 'below/a.ts', 'below/hidden.ts', 'below/new ż.ts', 'below/ignored.ts']) write(repo, path, 'changed\n');
  rmSync(join(repo, 'below/gone.ts'));
  for (const [key, value] of Object.entries({ 'core.fsmonitor': 'a-monitor', 'core.hooksPath': 'some-hooks', 'diff.external': 'a-diff', 'filter.own.clean': 'a-filter', 'filter.own.required': 'true' })) git(repo, 'config', key, value);
  return join(repo, 'below');
}

// The names the plugin and the tool both declare outside the tables. Nothing else holds one of them when it is a copy.
const APART: Record<string, string> = {
  CMD_META: 'a part of cmdArgument and cmdLine',
  FORBIDDEN: 'a part of plainText',
  HEX: 'a part of nameOf',
  LIMIT: "the most characters of a hook's text, and a number of other things in the tool",
  NAMED: 'a part of bytesOfName',
  PLAIN: 'a part of nameOf',
  blobsAt: "the tool's reads every path of a commit in one call of git, and the hook's reads a blob by its id",
  call: "the tool's asks a reviewer or a rule, and the hook's starts a program",
  ended: "the tool's asks whether a process is gone, and the hook's closes a turn",
  escaped: 'a part of plainText',
  fileNow: "the tool's reads a file of the law whole, and the hook's leaves out one that is too large for a waiver to count",
  findRoot: 'it reads the disk, and test 1521 holds it',
  fit: "the tool's fits a line on the terminal, and the hook's a text to what a host takes",
  listed: "the tool's are about locks, processes and rules, and the hook's joins names",
  main: 'each program has its own',
  relay: "the tool's passes on what a runner prints, and the hook's a message through the agent",
  sequence: 'a part of nameOf',
  strict: 'a part of nameOf',
  units: 'a part of plainText',
};

test('test 1520: each piece the plugin copies from the tool gives what the tool gives, or differs where the table says', () => {
  for (const { piece, hook, tool, equal, differs = [] } of COPIES) {
    assert.ok(equal.length > 0, piece);
    for (const given of equal) assert.deepEqual(hook(...(given as never[])), tool(...(given as never[])), `${piece}(${JSON.stringify(given)})`);
    for (const { why, given, ...wanted } of differs) {
      assert.notDeepEqual(wanted.hook, wanted.tool, `${piece}: ${why}`);
      assert.deepEqual({ hook: hook(...(given as never[])), tool: tool(...(given as never[])) }, wanted, `${piece}: ${why}`);
    }
  }
});

test('test 1521: the plugin finds the root of a law where the tool does, or differs where a row says', async () => {
  await inTemp((dir) => {
    const base = realpathSync(dir);
    const law = (root: string) => join(base, root, '.lawcheck', 'law.yaml');
    for (const root of ['outer', 'outer/inner', 'alone']) mkdirSync(join(law(root), '..'), { recursive: true });
    mkdirSync(join(base, 'outer/inner/deep'), { recursive: true });
    mkdirSync(join(base, 'outer/folder/deep'), { recursive: true });
    mkdirSync(join(base, 'bare'));
    writeFileSync(law('outer'), '');
    writeFileSync(law('outer/inner'), '');
    mkdirSync(law('outer/folder'), { recursive: true });
    mkdirSync(law('alone'));
    const rows: { start: string; hook: string | null; tool: string | null; why?: string }[] = [
      { start: 'outer', hook: 'outer', tool: 'outer' },
      { start: 'outer/inner', hook: 'outer/inner', tool: 'outer/inner' },
      { start: 'outer/inner/deep', hook: 'outer/inner', tool: 'outer/inner' },
      { start: 'bare', hook: null, tool: null },
      { start: 'outer/folder/deep', hook: 'outer', tool: 'outer/folder', why: 'a folder at the place of the law is a law the tool cannot read, and the hook looks further up' },
      { start: 'alone', hook: null, tool: 'alone', why: 'a folder at the place of the law is a law the tool cannot read, and the hook sees no law' },
    ];
    const at = (root: string | null) => (root === null ? null : join(base, root));
    for (const { start, hook, tool, why } of rows) {
      assert.equal(hook !== tool, why !== undefined, start);
      assert.deepEqual({ hook: hookRepository.findRoot(join(base, start)), tool: findRoot(tools.disk, join(base, start)) }, { hook: at(hook), tool: at(tool) }, start);
    }
  });
});

test('test 1523: each copy that asks git or reads a file gives what the tool gives, or differs where its row says', async () => {
  await inTemp((dir) => {
    const base = realpathSync(dir);
    const unborn = join(base, 'unborn');
    const roots = { work: workTree(base), unborn, outside: join(base, 'outside') };
    for (const root of [unborn, roots.outside]) mkdirSync(root);
    git(unborn, 'init', '-q');
    write(unborn, 'b.ts', '');
    write(unborn, 'a.ts', '');
    for (const [place, rows] of Object.entries(IN_REPOSITORY) as [keyof typeof roots, Row[]][]) {
      for (const { piece, hook, tool, differs } of rows) {
        const got = { hook: hook(roots[place]), tool: tool(roots[place]) };
        assert.notEqual(got.tool, undefined, piece);
        if (differs === undefined) assert.deepEqual(got.hook, got.tool, piece);
        else {
          assert.notDeepEqual(differs.hook, differs.tool, piece);
          assert.deepEqual(got, { hook: differs.hook, tool: differs.tool }, `${piece}: ${differs.why}`);
        }
      }
    }
  });
});

type Start = (name: string, args: string[], options: SpawnOptions) => ChildProcess;

// The hook's looks the program up itself, and the tool's takes the path that findProgram gave.
const STARTS: Record<'hook' | 'tool', Start> = {
  hook: (name, args, options) => hookPrograms.startProgram([name, ...args], options),
  tool: (name, args, options) => starts.startProgram(findProgram(name, options.env!)!, args, options),
};
const KILLS = { hook: hookPrograms.killGroup, tool: (pid: number, signal: NodeJS.Signals) => killGroup(process.env, pid, signal) };

async function endOf(child: ChildProcess): Promise<{ printed: string; code: number | null; signal: string | null }> {
  const printed: Buffer[] = [];
  child.stdout!.on('data', (chunk: Buffer) => printed.push(chunk));
  const [code, signal] = (await once(child, 'close')) as [number | null, string | null];
  return { printed: Buffer.concat(printed).toString('utf8'), code, signal };
}

test("test 1524: startProgram and killGroup of the hooks start a program and end its group as the tool's do", async () => {
  await inTemp(async (dir) => {
    const bin = join(realpathSync(dir), 'bin folder');
    mkdirSync(bin);
    writeFileSync(join(bin, 'show.cjs'), `process.stdout.write(JSON.stringify([process.argv.slice(2), process.cwd(), process.env.${starts.NO_CURRENT_FOLDER} ?? null]));\n`);
    writeFileSync(join(bin, 'stay.cjs'), "process.stdout.write('up');\nsetInterval(() => {}, 1000);\n");
    writeFileSync(join(bin, WINDOWS ? 'show.cmd' : 'show'), WINDOWS ? '@node "%~dp0show.cjs" %*\r\n' : '#!/bin/sh\nexec node "${0%/*}/show.cjs" "$@"\n', { mode: 0o755 });
    const env = { ...process.env, PATH: [bin, NODE_FOLDER, process.env.PATH].join(delimiter) };
    if (WINDOWS) for (const name of Object.keys(env)) if (name !== 'PATH' && name.toUpperCase() === 'PATH') delete (env as NodeJS.ProcessEnv)[name];
    const options: SpawnOptions = { cwd: bin, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true };
    const shown = await Promise.all((['hook', 'tool'] as const).map((side) => endOf(STARTS[side]('show', ARGUMENTS, options))));
    assert.deepEqual(shown[0], shown[1]);
    assert.deepEqual(JSON.parse(shown[0]!.printed)[0], ARGUMENTS);
    const killed = await Promise.all(
      (['hook', 'tool'] as const).map(async (side) => {
        const child = STARTS[side]('node', [join(bin, 'stay.cjs')], options);
        const end = endOf(child);
        await once(child.stdout!, 'data');
        KILLS[side](child.pid!, 'SIGTERM');
        return end;
      }),
    );
    assert.deepEqual(killed[0], killed[1]);
    assert.equal(killed[0]!.printed, 'up');
  });
});

function declaredIn(dir: string): Set<string> {
  const sources = readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' }).filter((file) => /\.([cm]?ts|mjs)$/.test(file));
  return new Set(sources.flatMap((file) => [...readFileSync(join(ROOT, dir, file), 'utf8').matchAll(/^(?:export )?(?:async )?(?:function|const|let|class) ([\w$]+)/gm)].map((found) => found[1]!)));
}

test('test 1522: a name that the plugin and the tool both declare is in a table of copies or among those held elsewhere, with the reason', () => {
  const tool = declaredIn('src');
  const shared = [...declaredIn('plugin/hooks')].filter((name) => tool.has(name)).sort();
  assert.ok(shared.includes('splitZ'), shared.join(', '));
  const held = new Set([...COPIES, ...Object.values(IN_REPOSITORY).flat()].map(({ piece }) => piece.split(',')[0]!).concat('startProgram', 'killGroup', Object.keys(APART)));
  assert.deepEqual(shared.filter((name) => !held.has(name)), []);
  assert.deepEqual(Object.keys(APART).filter((name) => !shared.includes(name)), []);
});
