import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, stringify } from 'yaml';
import { matchesAny } from '../guard/glob.ts';
import { git, inTemp, write } from './helpers.ts';
import { type Line, type SourceType, blocking, cloneOfHead, judge, runnerProbe } from './self-law-bench.ts';

const KEEP = '; pass the state in, or hold it in an object the caller creates';

const CYCLE = '; move what both need into a module that imports neither';

// The law with a type given back to each file, wherever the list of untyped files stands, and also once the list is gone.
function typed(...files: string[]): (law: string) => string {
  return (law) => {
    const doc = parse(law) as { types: { source: SourceType } };
    const source = doc.types.source;
    source.paths = source.paths.flatMap((pattern) => {
      const list = /^!((?:[\w-]+\/)+)\{([^}]*)\}\.ts$/.exec(pattern);
      if (list === null) return [pattern];
      const left = list[2]!.split(',').filter((name) => !files.includes(`${list[1]}${name}.ts`));
      return left.length === 0 ? [] : [`!${list[1]}{${left.join(',')}}.ts`];
    });
    for (const file of files) assert.ok(!source.paths.some((pattern) => pattern.startsWith('!') && matchesAny(file, [pattern.slice(1)])), `${file} is still left without a type`);
    return stringify(doc);
  };
}

test('question 160: programs-own-the-process, the process members of a program used outside the programs are found; the members an adapter needs pass', async () => {
  const whole = ' outside the programs; name the member it needs, or take it from the context the program passes';
  await judge('programs-own-the-process', {
    'src/steps/probe.ts': [
      ['export const a = () => process.env.HOME;', 'uses process.env outside the programs; take it from the context the program passes'],
      ['export const b = () => ({ ...process.env });', 'uses process.env outside the programs; take it from the context the program passes'],
      ['export const c = () => process.cwd();', 'uses process.cwd outside the programs; take it from the context the program passes'],
      ['export const d = () => process?.argv;', 'uses process.argv outside the programs; take it from the context the program passes'],
      ["export const e = () => process.stdout.write('x');", "uses process.stdout outside the programs; return the text in the command's result"],
      ["export const f = () => process.stderr.write('x');", "uses process.stderr outside the programs; return the text in the command's result"],
      ['export const g = () => process.exit(1);', 'uses process.exit outside the programs; leave it to src/cli.ts'],
      ["export const h = () => process.on('exit', () => {});", 'uses process.on outside the programs; leave it to src/cli.ts'],
      ["export const h1 = () => process.once('exit', () => {});", 'uses process.once outside the programs; leave it to src/cli.ts'],
      ["export const h2 = (f: () => void) => process.off('exit', f);", 'uses process.off outside the programs; leave it to src/cli.ts'],
      ['export const h3 = (m: object) => process.send?.(m);', 'uses process.send outside the programs; leave it to src/cli.ts'],
      ['export const h4 = () => process.stdin;', 'uses process.stdin outside the programs; leave it to src/cli.ts'],
      ['export const h5 = () => { process.exitCode = 2; };', 'uses process.exitCode outside the programs; leave it to src/cli.ts'],
      ["export const h6 = () => process.chdir('/');", 'uses process.chdir outside the programs; leave it to src/cli.ts'],
      ["export const i1 = () => console.log('x');", "uses console outside the programs; return the text in the command's result"],
      ["export const i = () => console.error('x');", "uses console outside the programs; return the text in the command's result"],
      ['export const j = () => [process.platform, process.pid, process.execPath, process.versions.node];'],
      ['export const k = (options) => options.process.env;'],
      ['const { env } = process;', `takes the whole process${whole}`],
      ['export const n = () => start(process);', `takes the whole process${whole}`],
      ['export const o = () => ({ ...process });', `takes the whole process${whole}`],
      ['export const p = /^(?:clean|process)$/;'],
      ['export const q = (process: { pid: number }) => ({ process: 1 });'],
      ["export const l = 'process.env in a string';"],
      ['export const m = () => `home ${process.env.HOME}`;', 'uses process.env outside the programs; take it from the context the program passes'],
    ],
    [runnerProbe()]: [["process.stdout.write('a program may');"], ["console.log('a program may');"]],
  });
});

const AT_LOAD: Line[] = [
  ["import { readFileSync } from 'node:fs';"],
  ["console.log('loaded');", 'runs a statement when the module loads; put it in a function that a program calls'],
  ['if (globalFlag) start();', 'runs a statement when the module loads; put it in a function that a program calls'],
  ['await start();', 'runs a statement when the module loads; put it in a function that a program calls'],
  ['registry.add(1);', 'runs a statement when the module loads; put it in a function that a program calls'],
  ['counter++;', 'runs a statement when the module loads; put it in a function that a program calls'],
  ['counter--;', 'runs a statement when the module loads; put it in a function that a program calls'],
  ['settings.mode = 1;', 'runs a statement when the module loads; put it in a function that a program calls'],
  ['table[0] = 1;', 'runs a statement when the module loads; put it in a function that a program calls'],
  ['for (const name of names) register(name);', 'runs a statement when the module loads; put it in a function that a program calls'],
  ['while (pending()) step();', 'runs a statement when the module loads; put it in a function that a program calls'],
  ['do step(); while (pending());', 'runs a statement when the module loads; put it in a function that a program calls'],
  ['try { start(); } catch {}', 'runs a statement when the module loads; put it in a function that a program calls'],
  ['switch (mode) {}', 'runs a statement when the module loads; put it in a function that a program calls'],
  ['new Watcher();', 'runs a statement when the module loads; put it in a function that a program calls'],
  ['void start();', 'runs a statement when the module loads; put it in a function that a program calls'],
  ["throw new Error('at load');", 'runs a statement when the module loads; put it in a function that a program calls'],
  ['!function () {}();', 'runs a statement when the module loads; put it in a function that a program calls'],
  [';[1].map(String);', 'runs a statement when the module loads; put it in a function that a program calls'],
  ['export let count = 0;', `keeps the variable count between calls${KEEP}`],
  ['var seen = [];', `keeps the variable seen between calls${KEEP}`],
  ['const live = new Set<number>();', `keeps the Set live between calls${KEEP}`],
  ['export const cache = new Map();', `keeps the Map cache between calls${KEEP}`],
  ["const text = readFileSync('a.txt', 'utf8');", 'computes text with readFileSync when the module loads; make it a function'],
  ['(() => { start(); })();', 'runs a statement when the module loads; put it in a function that a program calls'],
  ["['a', 'b'].forEach((name) => register(name));", 'runs a statement when the module loads; put it in a function that a program calls'],
  ['export const lifetime = createLifetime();', 'creates lifetime with createLifetime when the module loads; make it a function'],
  ['export const shape = makeShape();', 'creates shape with makeShape when the module loads; make it a function'],
  ['export const watcher = startWatcher();', 'creates watcher with startWatcher when the module loads; make it a function'],
  ['export const handle = openHandle();', 'creates handle with openHandle when the module loads; make it a function'],
  ['export const hook = registerHook();', 'creates hook with registerHook when the module loads; make it a function'],
  ['export const state = initState();', 'creates state with initState when the module loads; make it a function'],
  ['export const child = spawnChild();', 'creates child with spawnChild when the module loads; make it a function'],
  ['export const db = connectDb();', 'creates db with connectDb when the module loads; make it a function'],
  ['export const pool = Pool.create();', 'creates pool with Pool.create when the module loads; make it a function'],
  ['export const box = Object.create(null);', 'creates box with Object.create when the module loads; make it a function'],
  ['export const queue = new Pool();'],
  ['export const ready = setup();'],
  ['export const data = await load();', 'computes data with await when the module loads; make it a function'],
  ['export const value = (() => 1)();', 'computes value by running a function when the module loads; make it a function'],
  ['export const store = {};', `keeps the empty object store between calls${KEEP}`],
  ['const list: string[] = [];', `keeps the empty array list between calls${KEEP}`],
  ['const seen = new WeakMap();', `keeps the WeakMap seen between calls${KEEP}`],
  ['const marks = new WeakSet<object>();', `keeps the WeakSet marks between calls${KEEP}`],
  ['const liveGroups: (() => number)[] = [];', `keeps the empty array liveGroups between calls${KEEP}`],
  ['const releases = new Set<() => void>();', `keeps the Set releases between calls${KEEP}`],
  ['const pause = new Int32Array(new SharedArrayBuffer(4));', `keeps the Int32Array pause between calls${KEEP}`],
  ['const BYTES = new Uint8Array([1, 2]);'],
  ['export const held = { current: null } as { current: string | null };', `keeps the object of empty slots held between calls${KEEP}`],
  ["export const DEFAULTS = { provider: 'ollama', model: null };"],
  ['const totals = { calls: 0 };', `keeps totals, which line LINE changes, between calls${KEEP}`],
  ['const names = new Set(["a"]);', `keeps names, which line LINE changes, between calls${KEEP}`],
  ["const nested = { first: readFileSync('a.txt') };", 'computes nested with readFileSync when the module loads; make it a function'],
  ['export const server = createServer().listen(3000);', 'creates server with createServer when the module loads; make it a function'],
  ["const digest = createHash('sha256').update('x').digest('hex');", 'creates digest with createHash when the module loads; make it a function'],
  ['const late = await load() ?? null;', 'computes late with await when the module loads; make it a function'],
  ['const each = { first: [1, openHandle()], last: 2 };', 'creates each with openHandle when the module loads; make it a function'],
  ['const chained = pool().connect();', 'creates chained with connect when the module loads; make it a function'],
  ["const size = statSync('a.txt').size + 1;", 'computes size with statSync when the module loads; make it a function'],
  ["const WORDS = 'b a'.split(' ').sort().join(' ');"],
  ["const WINDOWS = NAME.startsWith('win') ? 1 : 2;"],
  ["const KEY_VARIABLES = ['LAWCHECK_REVIEWER_KEY'];"],
  ["const LATER = { open: async () => (await createServer()).listen(readFileSync('a.txt')) };"],
  ['const Kind = class { handle = openHandle(); run() { return startWatcher(); } };'],
  ['const changing = () => { totals.calls++; names.add("b"); };'],
  ['export class Registry {'],
  ['  static { start(); }', 'runs a statement when the module loads; put it in a function that a program calls'],
  ['  static entries = new Map<string, number>();', `keeps the static field entries between calls${KEEP}`],
  ['  static readonly order: string[] = [];', `keeps the static field order between calls${KEEP}`],
  ['  static readonly LIMIT = 3;'],
  ['  count = 0;'],
  ['}'],
  ['export const exists = (path: string): boolean => existsSync(path);'],
  ['export const read = async (path) => readFileSync(path);'],
  ["export const pattern = compile('x');"],
  ['const EMPTY = Object.freeze({});'],
  ["const EXTENSIONS = new Set(['.vue', '.svelte']);"],
  ['export const LIMIT = 30;'],
  ['type Name = string;'],
  ['interface Shape {}'],
  ['async function later(): Promise<void> {}'],
  ['enum Color { Red }'],
  ['declare const injected: string;'],
  ['abstract class Base {}'],
  ['function helper(): void {}'],
  ['export function run(): void {'],
  ["  console.log('inside a function');"],
  ['  let local = 0;'],
  ['}'],
];

test('question 160: modules-only-declare, a statement at load, a variable, an empty Set or Map and a Sync call at load are found; declarations pass', async () => {
  await judge('modules-only-declare', {
    'src/steps/probe.ts': AT_LOAD,
    [runnerProbe()]: [["console.log('a program may');"], ['let state = 0;']],
  });
});

test('question 160: no-import-cycles, a circle of value imports is found on each file of it; a type-only import closes no circle', async () => {
  await judge('no-import-cycles', {
    'src/core/a.ts': [["import { b } from './b.js';", `imports src/core/b.ts, which imports this file back${CYCLE}`], ['export const a = () => b;']],
    'src/core/b.ts': [["import { a } from './a.js';", `imports src/core/a.ts, which imports this file back${CYCLE}`], ['export const b = () => a;']],
    'src/core/x.ts': [["import { y } from './y.js';", `imports src/core/y.ts, which imports src/core/z.ts, which imports this file back${CYCLE}`], ['export const x = () => y;']],
    'src/core/c.ts': [["import type { D } from './d.js';"], ['export type C = D;']],
  }, {
    'src/core/y.ts': "import { z } from './z.js';\nexport const y = () => z;\n",
    'src/core/z.ts': "import { x } from './x.js';\nexport const z = () => x;\n",
    'src/core/d.ts': "import { c } from './c.js';\nexport type D = string;\nexport const d = c;\n",
  });
});

test('question 160: own-paths-in-one-place, import.meta outside src/adapters/own-files/ and the tool is found', async () => {
  const ask = "reads import.meta; src/adapters/own-files/ computes every path into Lawcheck's own folder, so ask it";
  await judge('own-paths-in-one-place', {
    'src/steps/probe.ts': [
      ['export const here = () => import.meta.url;', ask],
      ["export const folder = () => new URL('.', import.meta.url);", ask],
      ["export const text = 'import.meta in a string';"],
      ['// import.meta in a comment'],
    ],
    'src/adapters/own-files/manifest.ts': [["export const manifest = () => new URL('../../../package.json', import.meta.url);"]],
    'src/cli.ts': [['export const started = () => import.meta.url;']],
  }, {}, typed('src/cli.ts'));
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
