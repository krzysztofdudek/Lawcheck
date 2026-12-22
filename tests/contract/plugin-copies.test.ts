import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { inTemp, ROOT } from '../acceptance/helpers.ts';
import { killGroup } from '../../dist/adapters/processes/end-program.js';
import { absoluteEntry, absolutePath, findProgram, variableOf } from '../../dist/adapters/processes/find-program.js';
import * as starts from '../../dist/adapters/processes/start-program.js';
import * as limits from '../../dist/core/report/limits.js';
import * as runners from '../../dist/core/settings/runners.js';
import { plain } from '../../dist/core/text/escapes.js';
import { firstLine as toolFirstLine } from '../../dist/core/text/lines.js';
import { NO_REVIEWER } from '../../dist/output/prime.js';
import { findRoot } from '../../dist/steps/opening/root.js';
import { tools } from '../../dist/thread.js';
import { badRunner, PRIME_NO_REVIEWER } from '../../plugin/hooks/lib/messages.mjs';
import * as hookPrograms from '../../plugin/hooks/lib/programs.mjs';
import * as hookRepository from '../../plugin/hooks/lib/repository.mjs';
import { firstLine, plainText } from '../../plugin/hooks/lib/text.mjs';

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
const ENTRIES = ['', '.', 'node_modules/.bin', '/usr/bin', '"/usr/bin"', 'C:\\Tools', '"C:\\Tools"', '"'];
const CONFIGS = ['', 'runner: pnpm\n', '\uFEFFrunner: pnpm\n', 'runner:  yarn \t# why\r\nrunner: bun\r\n', 'runner: a#b', 'runner:\tnpx', ' runner: npx\n', 'reviewer:\n  runner: npx\n', 'runner:\n', 'runner: "npx"'];
const ARGUMENTS = ['', 'a', 'a b', 'a"b', 'a\\"b', 'a\\', '%PATH%', '^&|<>()!', './src/ż.ts'];

const NODE_FOLDER = dirname(process.execPath);

const filtered = (filter: (env: Record<string, string>) => void) => (path: string) => {
  const env = { PATH: path, Path: path, OTHER: path };
  filter(env);
  return env;
};

const ANY_CASE = 'a fault: outside Windows path and Path are other variables than PATH, and the hook takes the first of them it finds';

// The values both texts name after the word takes.
const taken = (text: string) => /takes (.*? or \w+)/.exec(text)?.[1];

const COPIES: Copy[] = [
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
  // The hook knows the line by its start alone.
  { piece: 'PRIME_NO_REVIEWER', hook: () => PRIME_NO_REVIEWER, tool: () => NO_REVIEWER.slice(0, PRIME_NO_REVIEWER.length), equal: ONCE },
];

// The names the plugin and the tool both declare outside the table. Nothing else holds one of them when it is a copy.
const APART: Record<string, string> = {
  CMD_META: 'a part of cmdArgument and cmdLine',
  FORBIDDEN: 'a part of plainText',
  LIMIT: "the most characters of a hook's text, and a number of other things in the tool",
  call: "the tool's asks a reviewer or a rule, and the hook's starts a program",
  escaped: 'a part of plainText',
  findRoot: 'it reads the disk, and test 1521 holds it',
  fit: "the tool's fits a line on the terminal, and the hook's a text to what a host takes",
  main: 'each program has its own',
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
  assert.ok(shared.includes('findProgram'), shared.join(', '));
  const held = new Set(COPIES.map(({ piece }) => piece).concat('startProgram', 'killGroup', Object.keys(APART)));
  assert.deepEqual(shared.filter((name) => !held.has(name)), []);
  assert.deepEqual(Object.keys(APART).filter((name) => !shared.includes(name)), []);
});
