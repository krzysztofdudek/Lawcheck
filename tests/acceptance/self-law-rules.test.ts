import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, stringify } from 'yaml';
import { git, inTemp, lawcheck, newRepository, write } from './helpers.ts';
import { judge, lawFiles, runnerProbe, tried } from './self-law-bench.ts';

test('question 160: layer-imports, an outside import a row does not hold, and a door taken by another file, are found; what a row holds passes', async () => {
  const core = 'which law-model may not; it may import from outside: yaml';
  const threads = 'imports node:worker_threads; only tool, parser, processes, git, readers may, so go through one of them';
  await judge('layer-imports', {
    'src/core/law/probe.ts': [
      ["import { parse } from 'yaml';"],
      ["import { createHash } from 'node:crypto';", `imports node:crypto, ${core}`],
      ["import './local.js';"],
      ["import { readFileSync } from 'node:fs';", `imports node:fs, ${core}`],
      ["import fs from 'fs';", `imports fs, ${core}`],
      ["export { pad } from 'left-pad';", `imports left-pad, ${core}`],
      ["const os = await import('node:os');", `imports node:os, ${core}`],
      ['import {'],
      ['  connect,'],
      ["} from 'node:net';", `imports node:net, ${core}`],
      ["import type { ChildProcess } from 'node:child_process';", 'imports node:child_process for a type; only processes may, so go through it'],
      ["import { Worker } from 'node:worker_threads';", threads],
      ["import { parseFile } from '@chrisdudek/runes/ast';", 'imports @chrisdudek/runes/ast; only parser, readers may, so go through one of them'],
      ["import{ join }from'node:path';", `imports node:path, ${core}`],
      ["import type{ Stats }from'node:fs';", `imports node:fs, ${core}`],
      ["import yamlAgain from 'yaml'; import { hostname } from 'node:os';", `imports node:os, ${core}`],
      ['const util = await import(`node:util`);', `imports node:util, ${core}`],
      ["const zlib = require('node:zlib');", `imports node:zlib, ${core}`],
      ["const data = await import('node:vm', { with: {} });", `imports node:vm, ${core}`],
      ["export * from 'node:events';", `imports node:events, ${core}`],
      ["export default 'node:fs';"],
      ["const text = 'node:fs in a string';"],
      ["// import { x } from 'node:fs';"],
    ],
    'src/core/law/bom.ts': [["\uFEFFimport { readFileSync } from 'node:fs';", `imports node:fs, ${core}`]],
    'src/core/review/probe.ts': [["import { createHash } from 'node:crypto';"]],
    'src/adapters/git/probe.ts': [
      ["import { readFileSync } from 'node:fs';"],
      ["import { receiveMessageOnPort } from 'node:worker_threads';"],
      ["import { spawnSync } from 'node:child_process';", 'imports node:child_process; only processes may, so go through it'],
      ["import { env } from 'node:process';", 'imports node:process; no type of src/ does'],
      ["import { Console } from 'node:console';", 'imports node:console; no type of src/ does'],
      ["import cluster from 'node:cluster';", 'imports node:cluster; no type of src/ does'],
      ["export const a = () => fetch('https://example.com');", 'calls fetch; only providers may, so go through it'],
      ["export const b = () => globalThis.fetch('https://example.com');", 'calls fetch; only providers may, so go through it'],
      ["export const c = () => process.getBuiltinModule('node:fs');", 'calls getBuiltinModule; only runner may, so go through it'],
      ["export const d = (git) => git.fetch('origin');"],
      ["export const e = 'fetch(url) in a string';"],
    ],
    'src/adapters/processes/probe.ts': [["import { spawn } from 'node:child_process';"], ["import { join } from 'node:path';"]],
    'src/adapters/providers/probe.ts': [["export const ask = () => fetch('https://example.com');"], ["import { Worker } from 'node:worker_threads';", threads]],
    'src/adapters/disk/probe.ts': [["import * as TreeSitter from 'web-tree-sitter';", 'imports web-tree-sitter; only parser, readers may, so go through one of them']],
    'src/adapters/readers/probe.ts': [["import { parseFile } from '@chrisdudek/runes/ast';"], ["import * as TreeSitter from 'web-tree-sitter';"], ["import { Worker } from 'node:worker_threads';"]],
    [runnerProbe()]: [["export const net = () => process.getBuiltinModule('node:net');"]],
    'plugin/hooks/probe.mjs': [["import { spawn } from 'node:child_process';"]],
  });
});

test('question 160: layer-imports, a type with no row is one finding about the whole file', async () => {
  await inTemp(async (dir) => {
    const files = lawFiles();
    files['.lawcheck/law.yaml'] = files['.lawcheck/law.yaml']!.replace('    types:\n      tool:\n', '    types:\n      extra:\n        paths: ["src/extra/**"]\n      tool:\n');
    files['src/extra/probe.ts'] = 'export const nothing = 1;\n';
    const repo = newRepository(dir, files);
    assert.deepEqual(await tried(repo, 'layer-imports', 'src/extra/probe.ts'), [' the type extra has no row in .lawcheck/rules/layer-imports.mjs; add one that names what it may import from outside']);
  });
});

test('question 160: pure-layers, process, globalThis, console, fetch, the clock, randomness and timers in core and output are found; a property and text pass', async () => {
  const core = '; a core module takes what it needs as an argument';
  await judge('pure-layers', {
    'src/core/probe.ts': [
      ['export const a = () => process.platform;', `reads process${core}`],
      ['export const b = () => ({ ...process.env });', `reads process${core}`],
      ['export const c = () => globalThis.structuredClone;', `reads globalThis${core}`],
      ["export const d = () => console.log('x');", `uses console${core}`],
      ["export const e = () => fetch('https://example.com');", `calls fetch${core}`],
      ['export const f = () => Date.now();', `reads the clock${core}`],
      ['export const g = () => new Date();', `reads the clock${core}`],
      ['export const h = () => Math.random();', `draws a random number${core}`],
      ['export const h1 = () => randomUUID();', `draws a random number${core}`],
      ['export const h2 = () => crypto.randomUUID();', `draws a random number${core}`],
      ['export const h3 = () => randomBytes(8);', `draws a random number${core}`],
      ['export const g1 = () => Date();', `reads the clock${core}`],
      ['export const g2 = Date.now;', `reads the clock${core}`],
      ['const { now } = Date;', `reads the clock${core}`],
      ['export const g3 = () => performance.now();', `reads the clock${core}`],
      ['export const g4 = (ms: number) => new Date(ms);'],
      ['export const g5 = (text: string) => Date.parse(text);'],
      ['export const i = () => setTimeout(() => {}, 1);', `starts a timer${core}`],
      ['export const i1 = () => setInterval(() => {}, 1);', `starts a timer${core}`],
      ['export const i2 = () => setImmediate(() => {});', `starts a timer${core}`],
      ['export const h4 = (a: Uint8Array) => crypto.getRandomValues(a);', `draws a random number${core}`],
      ['export const h5 = () => randomInt(6);', `draws a random number${core}`],
      ['export const h6 = (b: Buffer) => randomFillSync(b);', `draws a random number${core}`],
      ['export const h7 = (b: Buffer, done: () => void) => randomFill(b, done);', `draws a random number${core}`],
      ['export const j = (options) => options.process;'],
      ['export const k = (date: Date) => date.getTime();'],
      ["export const l = 'process.env and Date.now() in a string';"],
      ['// console.log() in a comment'],
      ['export const t = () => `at ${Date.now()}`;', `reads the clock${core}`],
      ['export const u = (n: number) => `process and Date.now() in the text of ${n} and ${`${n}`}`;'],
    ],
    'src/core/uses/probe.ts': [['export const m = () => Date.now();', 'reads the clock; a uses module takes what it needs as an argument']],
    'src/protocol/probe.ts': [['export const m = () => Date.now();', 'reads the clock; a protocol module takes what it needs as an argument']],
    'src/output/probe.ts': [["export const m = () => console.log('x');", 'uses console; an output module takes what it needs as an argument']],
  });
});

interface Break {
  rule: string;
  path: string;
  line: number | null;
  clean: string;
  broken: string;
}

const many = (count: number, one: (index: number) => string): string => Array.from({ length: count }, (_, index) => one(index)).join('');

const inFunction = (name: string, body: string): string => `export function ${name}(a: number): number {\n${body}  return a;\n}\n`;

const nested = (levels: number): string => `${'  if (a) {\n'.repeat(levels)}  a++;\n${'  }\n'.repeat(levels)}`;

const wide = (width: number): string => `export const wide = [${'1'.repeat(width - 23)}];\n`;

// The same code twice, once with the break and once without it. Where a rule holds a limit, the clean code stands at it and the broken code one past it.
const BREAKS: Break[] = [
  { rule: 'tests-wait-for-events', path: 'tests/unit/wait.test.ts', line: 1, clean: 'export const wait = 1;\n', broken: 'export const wait = () => setTimeout(() => {}, 1);\n' },
  { rule: 'layer-imports', path: 'src/core/text/imports.ts', line: 1, clean: "import { join } from 'node:path';\n", broken: "import { readFileSync } from 'node:fs';\n" },
  { rule: 'pure-layers', path: 'src/core/report/clock.ts', line: 1, clean: 'export const at = (now: number) => now;\n', broken: 'export const at = () => Date.now();\n' },
  { rule: 'pure-layers', path: 'src/elsewhere/clock.ts', line: 1, clean: 'export const elsewhereAt = (now: number) => now;\n', broken: 'export const elsewhereAt = () => Date.now();\n' },
  { rule: 'programs-own-the-process', path: 'src/adapters/disk/home.ts', line: 1, clean: 'export const home = (env: { HOME: string }) => env.HOME;\n', broken: 'export const home = () => process.env.HOME;\n' },
  { rule: 'modules-only-declare', path: 'src/steps/opening/count.ts', line: 1, clean: 'export const count = 1;\n', broken: 'export let count = 1;\n' },
  { rule: 'modules-only-declare', path: 'src/steps/opening/server.ts', line: 1, clean: 'export const server = () => createServer().listen(3000);\n', broken: 'export const server = createServer().listen(3000);\n' },
  { rule: 'modules-only-declare', path: 'src/steps/opening/digest.ts', line: 1, clean: "export const digest = 'b a'.split(' ').sort().join(' ');\n", broken: "export const digest = createHash('sha256').update('x').digest('hex');\n" },
  { rule: 'modules-only-declare', path: 'src/steps/opening/loaded.ts', line: 1, clean: 'export const loaded = async () => await load() ?? null;\n', broken: 'export const loaded = await load() ?? null;\n' },
  { rule: 'modules-only-declare', path: 'src/steps/opening/texts.ts', line: 1, clean: "export const texts = { read: (names: string[]) => names.map((name) => readFileSync(name, 'utf8')) };\n", broken: "export const texts = NAMES.map((name) => readFileSync(name, 'utf8'));\n" },
  { rule: 'modules-only-declare', path: 'src/steps/opening/present.ts', line: 1, clean: 'export const present = NAMES.filter((name) => name.length > 0);\n', broken: 'export const present = NAMES.filter((name) => existsSync(name));\n' },
  { rule: 'modules-only-declare', path: 'src/steps/opening/names.ts', line: 1, clean: 'export const byName = Object.fromEntries(NAMES.map((name) => [name, () => readFileSync(name)]));\n', broken: "export const byName = Object.fromEntries(NAMES.map((name) => [name, readFileSync(name, 'utf8')]));\n" },
  { rule: 'modules-only-declare', path: 'src/steps/opening/handles.ts', line: 1, clean: 'export const handles = (names: string[]) => names.map((name) => openHandle(name));\n', broken: 'export const handles = NAMES.map((name) => openHandle(name));\n' },
  { rule: 'no-import-cycles', path: 'src/core/law/first.ts', line: 1, clean: "import type { second } from './second.js';\nexport const first = (x: typeof second) => x;\n", broken: "import { second } from './second.js';\nexport const first = () => second;\n" },
  { rule: 'own-paths-in-one-place', path: 'src/adapters/disk/here.ts', line: 1, clean: 'export const here = (url: string) => url;\n', broken: 'export const here = () => import.meta.url;\n' },
  { rule: 'commands-stay-apart', path: 'src/commands/one/index.ts', line: 1, clean: "import { own } from './own.js';\nexport const one = own;\n", broken: "import { two } from '../two/index.js';\nexport const one = two;\n" },
  { rule: 'functions-stay-small', path: 'src/core/text/long.ts', line: 1, clean: inFunction('long', '  a++;\n'.repeat(57)), broken: inFunction('long', '  a++;\n'.repeat(58)) },
  { rule: 'functions-stay-small', path: 'src/core/text/branched.ts', line: 1, clean: inFunction('branched', '  if (a) a++;\n'.repeat(14)), broken: inFunction('branched', '  if (a) a++;\n'.repeat(15)) },
  { rule: 'functions-stay-small', path: 'src/core/text/deep.ts', line: 1, clean: inFunction('deep', nested(3)), broken: inFunction('deep', nested(4)) },
  { rule: 'functions-stay-small', path: 'src/core/text/given.ts', line: 1, clean: 'export const given = (a: 1, b: 2, c: 3, d: 4) => [a, b, c, d];\n', broken: 'export const given = (a: 1, b: 2, c: 3, d: 4, e: 5) => [a, b, c, d, e];\n' },
  { rule: 'files-stay-small', path: 'src/core/text/tall.ts', line: null, clean: many(400, (i) => `export const n${i} = ${i};\n`), broken: many(401, (i) => `export const n${i} = ${i};\n`) },
  { rule: 'lines-stay-readable', path: 'src/core/text/wide.ts', line: 1, clean: wide(140), broken: wide(141) },
  { rule: 'names-have-one-home', path: 'src/core/text/named.ts', line: 1, clean: 'export function onlyHere(): void {}\n', broken: 'export function elsewhere(): void {}\n' },
  { rule: 'errors-come-from-builders', path: 'src/steps/opening/lost.ts', line: 1, clean: "export const lost = () => errorItem('no-git', 'git is gone');\n", broken: "export const lost = () => ({ code: 'no-git', file: null, line: null, message: 'git is gone' });\n" },
  { rule: 'errors-come-from-builders', path: 'src/steps/opening/step.ts', line: 1, clean: 'export const step = (fix: string) => thenCheck(fix);\n', broken: 'export const step = (fix: string) => `${fix}, then run lawcheck check`;\n' },
  { rule: 'errors-come-from-builders', path: 'src/steps/opening/handed.ts', line: 1, clean: 'export const handed = (code: string, message: string) => errorItem(code, message);\n', broken: 'export const handed = (code: string, message: string) => ({ code, file: null, line: null, message });\n' },
  { rule: 'catches-say-why', path: 'src/steps/opening/outer.ts', line: 4, clean: 'export function outer(read: () => void, tidy: () => void): void {\n  try {\n    read();\n  } catch {\n    // Tidying only saves room.\n    try {\n      tidy();\n    } catch {\n      // Tidying may fail.\n    }\n  }\n}\n', broken: 'export function outer(read: () => void, tidy: () => void): void {\n  try {\n    read();\n  } catch {\n    try {\n      tidy();\n    } catch {\n      // Tidying may fail.\n    }\n  }\n}\n' },
  { rule: 'catches-say-why', path: 'src/steps/opening/quiet.ts', line: 5, clean: 'export function quiet(read: () => void): boolean {\n  try {\n    read();\n    return true;\n  } catch {\n    // A read that fails counts as no read.\n    return false;\n  }\n}\n', broken: 'export function quiet(read: () => void): boolean {\n  try {\n    read();\n    return true;\n  } catch {\n    return false;\n  }\n}\n' },
  { rule: 'values-are-checked-where-they-enter', path: 'src/steps/opening/cast.ts', line: 1, clean: 'export const cast = (a: unknown) => a;\n', broken: 'export const cast = (a: unknown) => a as string;\n' },
  { rule: 'values-are-checked-where-they-enter', path: 'src/steps/opening/angled.ts', line: 1, clean: 'export const angled = (a: unknown) => [a] as const;\n', broken: 'export const angled = (a: unknown) => <string>a;\n' },
  { rule: 'values-are-checked-where-they-enter', path: 'src/steps/opening/checked.ts', line: 1, clean: 'export const checked = (a: string[]) => [a] satisfies string[][];\n', broken: 'export const checked = (a: string[]) => a[0]!;\n' },
  { rule: 'values-are-checked-where-they-enter', path: 'src/steps/opening/later.ts', line: 2, clean: 'export function later(): void {\n  let a: string;\n}\n', broken: 'export function later(): void {\n  let a!: string;\n}\n' },
  { rule: 'values-are-checked-where-they-enter', path: 'src/steps/opening/held.ts', line: 2, clean: 'export class Held {\n  name?: string;\n}\n', broken: 'export class Held {\n  name!: string;\n}\n' },
  { rule: 'values-are-checked-where-they-enter', path: 'src/output/read.ts', line: 1, clean: 'export const read = (a: string) => a;\n', broken: 'export const read = (a: unknown) => a as string;\n' },
];

const BESIDE: Record<string, string> = {
  'src/core/law/second.ts': "import { first } from './first.js';\nexport const second = () => first;\n",
  'src/commands/one/own.ts': 'export const own = 1;\n',
  'src/commands/two/index.ts': 'export const two = 2;\n',
  'src/core/report/home.ts': 'export const elsewhere = (): void => undefined;\n',
  'src/core/report/codes.ts': "export const TABLE = {\n  'no-git': { kind: 'exit 2' },\n};\n",
};

// The law with its script rules alone: a file no reviewer has judged is a finding of every reviewer rule.
function scriptRulesOnly(files: Record<string, string>): { files: Record<string, string>; rules: string[] } {
  const kept = Object.fromEntries(Object.entries(files).filter(([path]) => !/^\.lawcheck\/rules\/[^/]+\.md$/.test(path)));
  const law = parse(kept['.lawcheck/law.yaml']!) as { rules: Record<string, object> };
  const rules = Object.keys(law.rules).filter((id) => kept[`.lawcheck/rules/${id}.mjs`] !== undefined);
  law.rules = Object.fromEntries(rules.map((id) => [id, law.rules[id]!]));
  const text = JSON.stringify(law, (key, value: unknown) => (key === 'rules' && Array.isArray(value) ? value.filter((id: string) => rules.includes(id)) : value));
  return { files: { ...kept, '.lawcheck/law.yaml': stringify(JSON.parse(text)) }, rules };
}

test('question 160: a planted break of each script rule turns check red and the same code without it is green, one past each limit and at it', async () => {
  await inTemp(async (dir) => {
    const { files, rules } = scriptRulesOnly(lawFiles());
    assert.deepEqual([...new Set(BREAKS.map(({ rule }) => rule))].sort(), rules.sort());
    const repo = newRepository(dir, files);
    const checked = async (side: 'clean' | 'broken') => {
      for (const [path, content] of Object.entries(BESIDE)) write(repo, path, content);
      for (const found of BREAKS) write(repo, found.path, found[side]);
      git(repo, 'add', '-A');
      const run = await lawcheck(repo, ['check', '--base', 'HEAD', '--json']);
      assert.equal(run.stderr, '');
      const report = JSON.parse(run.stdout) as { result: string; findings: { rule: string | null; severity: string; file: string; line?: number | null; message: string }[] };
      return { code: run.code, result: report.result, found: report.findings.map((f) => `${f.rule} ${f.severity} ${f.file}:${f.line ?? ''}`).sort(), text: run.stdout };
    };
    const clean = await checked('clean');
    assert.deepEqual({ code: clean.code, result: clean.result, found: clean.found }, { code: 0, result: 'pass', found: [] }, clean.text);
    const broken = await checked('broken');
    // A circle and a twin are found in the file beside the break too.
    const beside = ['no-import-cycles error src/core/law/second.ts:1', 'names-have-one-home error src/core/report/home.ts:1'];
    assert.deepEqual(broken.found, [...BREAKS.map(({ rule, path, line }) => `${rule} error ${path}:${line ?? ''}`), ...beside].sort(), broken.text);
    assert.deepEqual({ code: broken.code, result: broken.result }, { code: 1, result: 'fail' });
  });
});

test('question 160: functions-stay-small, what counts as a path, a level and a parameter, and a function inside another is measured on its own', async () => {
  const fix = { paths: 'move a decision of it into a function with a name', levels: 'return early, or move the inner level into a function with a name', parameters: 'pass what belongs together as one object' };
  await judge('functions-stay-small', {
    'src/core/text/probe.ts': [
      ['export const a = (x: any) => (x && x || x) ?? (x ? 1 : 2) ?? x && x && x && x && x && x && x && x && x;'],
      ['export const b = (x: any) => (x && x || x) ?? (x ? 1 : 2) ?? x && x && x && x && x && x && x && x && x && x && x;', `b has 16 paths through it, and the most is 15; ${fix.paths}`],
      ["export const c = 'if && || ?? if && || ?? if && || ?? if && || ?? if && || ?? if && ||';"],
      ['export function d(x: any) { if (x) {} else if (x) {} else if (x) {} else if (x) {} else if (x) {} }'],
      ['export function e(x: any) { for (;;) { while (x) { try { switch (x) { default: } } catch {} } } }', `e has 4 levels of nesting, and the most is 3; ${fix.levels}`],
      ['export function f(x: any) { for (;;) { while (x) { if (x) { x(() => { if (x) {} }); } } } }'],
      ['export function g(this: object, a: 1, b: 2, c: 3, d: 4) {}'],
      ['export function h({ a }: any, [b]: any, c = 1, d?: 2, ...e: 3[]) {}', `h has 5 parameters, and the most is 4; ${fix.parameters}`],
      ['export class K { m(a: 1, b: 2, c: 3, d: 4, e: 5) {} }', `m has 5 parameters, and the most is 4; ${fix.parameters}`],
      ['export type T = (a: 1, b: 2, c: 3, d: 4, e: 5) => void;'],
      ['setUp((a: 1, b: 2, c: 3, d: 4, e: 5) => a);', `a function with no name has 5 parameters, and the most is 4; ${fix.parameters}`],
    ],
  });
});

test('question 160: lines-stay-readable, the text of strings, templates and comments is left out and the code in a template counts', async () => {
  const long = 'x'.repeat(200);
  const says = (width: number) => `has ${width} characters of code, its strings and comments left out, and the most is 140; break the line, or give a part of it a name`;
  await judge('lines-stay-readable', {
    'src/core/text/probe.ts': [
      [`export const a = '${long}';`],
      [`export const b = \`${long}\${a}${long}\`;`],
      [`export const c = 1; // ${long}`],
      [`/* ${long} */ export const d = 1;`],
      [`export const e = \`\${${long}}\`;`, says(223)],
      [`export const f = '${long}' + ${long};`, says(223)],
      ['export const g = `'],
      [long],
      ['`;'],
      [`export const ${'g'.repeat(121)} = 12;`],
      [`export const ${'h'.repeat(122)} = 12;`, says(141)],
    ],
    'site/theme/Probe.vue': [['<template>'], [`<p>${long}</p>`], ['</template>'], ['<script setup lang="ts">'], [`const a = ${'1'.repeat(140)};`, says(151)], ['</script>']],
  });
});

test('question 160: names-have-one-home, a function at the top of two modules is found on both, and one name in the tool and the plugin, a name inside a function and the check of each rule pass', async () => {
  const twin = (name: string, path: string) => `defines the function ${name}, and so does ${path}; keep one and import it, or name what differs`;
  await judge('names-have-one-home', {
    'src/core/text/probe.ts': [
      ['export function plain() {}', twin('plain', 'src/core/text/other.ts')],
      ['const arrow = (a: string): string => a;', twin('arrow', 'src/core/text/other.ts')],
      ['export const typed: (a: () => void) => void = async (a) => a();', twin('typed', 'src/core/text/other.ts')],
      ['const value = (1 + 2);'],
      ['export const split = (', twin('split', 'src/core/text/other.ts')],
      ['  a: string,'],
      [') => a;'],
      ['function outer() {'],
      ['  function inner() {}'],
      ['}'],
      ['export function shared() {}'],
    ],
    'plugin/hooks/lib/probe.mjs': [['export function shared() {}']],
    '.lawcheck/rules/pure-layers.mjs': [['export function check() {}']],
  }, {
    'src/core/text/other.ts': 'export async function* plain() {}\nexport const arrow = function () {};\nconst typed = <T>(a: T) => a;\nexport const value = 3;\nconst split = x => x;\nexport const inner = () => 1;\n',
  });
});

test('test 2021: tests-wait-for-events, setTimeout in a test is found, and passes in the harness', async () => {
  const line = "export const a = () => new Promise((done) => setTimeout(done, 1));";
  await judge('tests-wait-for-events', {
    'tests/unit/probe.test.ts': [[line, 'takes setTimeout in a test; wait for what the test asks for, or meet time through tests/harness/time.ts']],
    'tests/harness/probe.ts': [[line]],
  });
});

test('test 2022: tests-wait-for-events, setInterval in a test is found, and passes in the harness', async () => {
  const line = "export const a = () => globalThis.setInterval(() => {}, 1);";
  await judge('tests-wait-for-events', {
    'tests/unit/probe.test.ts': [[line, 'takes setInterval in a test; wait for what the test asks for, or meet time through tests/harness/time.ts']],
    'tests/harness/probe.ts': [[line]],
  });
});

test('test 2023: tests-wait-for-events, setImmediate in a test is found, and passes in the harness', async () => {
  const line = "const soon = setImmediate;";
  await judge('tests-wait-for-events', {
    'tests/unit/probe.test.ts': [[line, 'takes setImmediate in a test; wait for what the test asks for, or meet time through tests/harness/time.ts']],
    'tests/harness/probe.ts': [[line]],
  });
});

test('test 2024: tests-wait-for-events, Atomics in a test is found, and passes in the harness', async () => {
  const line = "export const a = (cell) => Atomics.wait(cell, 0, 0, 1);";
  await judge('tests-wait-for-events', {
    'tests/unit/probe.test.ts': [[line, 'takes Atomics in a test; wait for what the test asks for, or meet time through tests/harness/time.ts']],
    'tests/harness/probe.ts': [[line]],
  });
});

test('test 2025: tests-wait-for-events, node:timers in a test is found, and passes in the harness', async () => {
  const line = "import { setTimeout as sleep } from 'node:timers/promises';";
  await judge('tests-wait-for-events', {
    'tests/unit/probe.test.ts': [[line, 'takes node:timers in a test; wait for what the test asks for, or meet time through tests/harness/time.ts']],
    'tests/harness/probe.ts': [[line]],
  });
});

test('test 2026: tests-wait-for-events, a timer in the text of a planted program and a name the file declares are its own', async () => {
  await judge('tests-wait-for-events', {
    'tests/unit/probe.test.ts': [
      ["export const planted = 'setInterval(() => {}, 1000)';"],
      ['// setTimeout in a comment'],
      ['const setImmediate = (act) => act();'],
      ['export const a = () => setImmediate(() => {});'],
    ],
  });
});
