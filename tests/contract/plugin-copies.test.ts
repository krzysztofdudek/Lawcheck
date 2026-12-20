import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { inTemp, ROOT } from '../acceptance/helpers.ts';
import * as config from '../../dist/config.js';
import { firstLine as toolFirstLine } from '../../dist/law.js';
import * as limits from '../../dist/limits.js';
import * as names from '../../dist/names.js';
import * as output from '../../dist/output.js';
import { NO_REVIEWER } from '../../dist/prime.js';
import * as programs from '../../dist/programs.js';
import * as setup from '../../dist/setup.js';
import { LOCAL } from '../../dist/verdicts.js';
import { MARKER } from '../../dist/waivers.js';
import * as hookLawcheck from '../../plugin/hooks/lib/lawcheck.mjs';
import { PRIME_NO_REVIEWER } from '../../plugin/hooks/lib/messages.mjs';
import * as hookNames from '../../plugin/hooks/lib/names.mjs';
import * as hookPrograms from '../../plugin/hooks/lib/programs.mjs';
import * as hookRepository from '../../plugin/hooks/lib/repository.mjs';
import { OWN } from '../../plugin/hooks/lib/snapshot.mjs';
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

const filtered = (filter: (env: Record<string, string>) => void) => (path: string) => {
  const env = { PATH: path, Path: path, OTHER: path };
  filter(env);
  return env;
};

const COPIES: Copy[] = [
  { piece: 'nameOf', hook: hookNames.nameOf, tool: names.nameOf, equal: BYTES.map((bytes) => [bytes]) },
  { piece: 'bytesOfName', hook: hookNames.bytesOfName, tool: names.bytesOfName, equal: [...TEXTS, ...ESCAPED].map((name) => [name]) },
  { piece: 'onDisk', hook: hookNames.onDisk, tool: names.onDisk, equal: [...TEXTS, ...ESCAPED].map((name) => ['/root', name]) },
  { piece: 'quotedLine', hook: hookNames.quotedLine, tool: names.quotedLine, equal: BYTES.flatMap((bytes) => [['', bytes], ['pre "fix"/', bytes]]) },
  {
    piece: 'plainText',
    hook: plainText,
    tool: output.plain,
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
  { piece: 'RUNNERS', hook: () => hookRepository.RUNNERS, tool: () => config.RUNNER_COMMANDS, equal: ONCE },
  { piece: 'runnerValue', hook: hookRepository.runnerValue, tool: config.runnerOf, equal: CONFIGS.map((text) => [text]) },
  { piece: 'CONFIG_BYTES', hook: () => hookRepository.CONFIG_BYTES, tool: () => limits.CONFIG_BYTES, equal: ONCE },
  { piece: 'variableOf', hook: hookPrograms.variableOf, tool: (env: Record<string, string>, name: string) => programs.variableOf(env, name, 'win32'), equal: [[{ Path: 'a' }, 'PATH'], [{ PATH: 'a' }, 'PATH'], [{}, 'PATH']] },
  { piece: 'absoluteEntry', hook: hookPrograms.absoluteEntry, tool: (dir: string) => programs.absoluteEntry(dir, WINDOWS), equal: ENTRIES.map((dir) => [dir]) },
  { piece: 'absolutePath', hook: filtered(hookPrograms.absolutePath), tool: filtered(programs.absolutePath), equal: [...ENTRIES, ENTRIES.join(delimiter)].map((path) => [path]) },
  { piece: 'findProgram', hook: hookPrograms.findProgram, tool: programs.findProgram, equal: [['node', process.env], ['no-such-program', process.env], ['node', {}], ['node', { PATH: '.' }]] },
  { piece: 'NO_CURRENT_FOLDER', hook: () => hookPrograms.NO_CURRENT_FOLDER, tool: () => programs.NO_CURRENT_FOLDER, equal: ONCE },
  { piece: 'cmdArgument', hook: hookPrograms.cmdArgument, tool: programs.cmdArgument, equal: ARGUMENTS.map((argument) => [argument]) },
  { piece: 'cmdLine', hook: hookPrograms.cmdLine, tool: programs.cmdLine, equal: [['C:/Program Files/lawcheck.cmd', ARGUMENTS], ['C:\\a&b\\x.bat', []]] },
  { piece: 'MARKER', hook: () => hookTurn.MARKER, tool: () => MARKER, equal: ONCE },
  { piece: 'LARGEST', hook: () => hookTurn.LARGEST, tool: () => limits.FILE_TEXT_BYTES, equal: ONCE },
  { piece: 'OWN', hook: () => OWN, tool: () => `${LOCAL}/`, equal: ONCE },
  { piece: 'isLaw', hook: hookTurn.isLaw, tool: (path: string) => path === setup.LAW || path === config.CONFIG || path.startsWith(setup.RULES_DIR), equal: [[setup.LAW], [config.CONFIG], [`${setup.RULES_DIR}a.mjs`], ['.lawcheck/verdicts'], ['src/a.ts']] },
  // The hook knows the line by its start alone.
  { piece: 'PRIME_NO_REVIEWER', hook: () => PRIME_NO_REVIEWER, tool: () => NO_REVIEWER.slice(0, PRIME_NO_REVIEWER.length), equal: ONCE },
  {
    piece: 'ANSWERS',
    hook: () => hookLawcheck.ANSWERS,
    tool: () => {
      const run = { mode: 'full', base: null, changed: 1, debt: [], waivers: [] } as const;
      const finding = { code: 'r', rule: 'r', severity: 'error', debt: false, file: 'a.ts', type: 't', message: 'm', why: 'w' } as never;
      const printed = [output.renderReport({ ...run, findings: [] }, false), output.renderReport({ ...run, findings: [finding] }, false), output.renderErrors([{ code: 'usage', file: null, line: null, message: 'x' }], false)];
      return printed.map((text) => /^lawcheck: [A-Z]+ {2}/.exec(text)?.[0]);
    },
    equal: ONCE,
  },
];

// A name that the tool and the plugin both export, where the plugin's is no copy.
const APART: Record<string, string> = {
  call: "the tool's asks a reviewer, and the hook's starts a program",
  findRoot: 'it reads the disk, and the test below holds it',
  startProgram: "the hook's looks the program up on PATH, and the tool's takes the path it found",
  killGroup: "the tool's also says whether a process ended",
};

test('plugin-slice §5: each piece the plugin copies from the tool gives what the tool gives, or differs where the table says', () => {
  for (const { piece, hook, tool, equal, differs = [] } of COPIES) {
    assert.ok(equal.length > 0, piece);
    for (const given of equal) assert.deepEqual(hook(...(given as never[])), tool(...(given as never[])), `${piece}(${JSON.stringify(given)})`);
    for (const { why, given, ...wanted } of differs) {
      assert.notDeepEqual(wanted.hook, wanted.tool, `${piece}: ${why}`);
      assert.deepEqual({ hook: hook(...(given as never[])), tool: tool(...(given as never[])) }, wanted, `${piece}: ${why}`);
    }
  }
});

test('plugin-slice §5: the plugin finds the root of a law where the tool does, or differs where a row says', async () => {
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
      assert.deepEqual({ hook: hookRepository.findRoot(join(base, start)), tool: setup.findRoot(join(base, start)) }, { hook: at(hook), tool: at(tool) }, start);
    }
  });
});

function exportsOf(dir: string): Set<string> {
  const files = readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' }).filter((file) => /\.(ts|mjs)$/.test(file));
  return new Set(files.flatMap((file) => [...readFileSync(join(ROOT, dir, file), 'utf8').matchAll(/^export (?:async )?(?:function|const|class) ([\w$]+)/gm)].map((found) => found[1]!)));
}

test('plugin-slice §5: a name that the plugin and the tool both export is in the table of copies or among those that are none', () => {
  const tool = exportsOf('src');
  const shared = [...exportsOf('plugin/hooks')].filter((name) => tool.has(name)).sort();
  assert.ok(shared.includes('nameOf'), shared.join(', '));
  const held = new Set([...COPIES.map(({ piece }) => piece), ...Object.keys(APART)]);
  assert.deepEqual(shared.filter((name) => !held.has(name)), []);
  assert.deepEqual(Object.keys(APART).filter((name) => !shared.includes(name)), []);
});
