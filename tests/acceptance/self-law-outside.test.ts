import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, stringify } from 'yaml';
import { matchesAny } from '../guard/glob.ts';
import { git, inTemp, newRepository, ROOT } from './helpers.ts';
import { expected, fullCheck, lawFiles, type Line, type Report, runnerProbe, seeRepository, type SourceType, text } from './self-law-bench.ts';

// The law of this repository with one of its rules, or with its types alone, judges all the files in one run.
async function found(rule: string | null, files: Record<string, string>): Promise<Report['findings']> {
  const own = Object.fromEntries(Object.entries(lawFiles()).filter(([path]) => /^\.lawcheck\/(?:law\.yaml$|rules\/lib\/)/.test(path) || path === `.lawcheck/rules/${rule}.mjs`));
  const law = parse(own['.lawcheck/law.yaml']!) as { rules: Record<string, object> };
  law.rules = rule === null ? {} : { [rule]: law.rules[rule]! };
  const kept = JSON.stringify(law, (key, value: unknown) => (key === 'rules' && Array.isArray(value) ? value.filter((id) => id === rule) : value));
  return inTemp(async (dir) => (await fullCheck(newRepository(dir, { ...own, '.lawcheck/law.yaml': stringify(JSON.parse(kept)), ...files }))).findings);
}

async function judge(rule: string, probes: Record<string, Line[]>): Promise<void> {
  const findings = (await found(rule, Object.fromEntries(Object.entries(probes).map(([path, lines]) => [path, text(lines)])))).filter((finding) => finding.rule === rule);
  const of = (path: string) => findings.filter(({ file }) => file === path).map(({ line, message }) => `${line ?? ''} ${message}`).sort();
  for (const [path, lines] of Object.entries(probes)) assert.deepEqual(of(path), expected(lines), path);
}

test('test 1581: layer-imports, an import by a computed name, and fetch through the global object or under another name, are found; a written name and a fetch of the file or of another object pass', async () => {
  const computed = 'imports a module by a computed name, which no row can judge; write its name out';
  const fetches = 'calls fetch; only providers may, so go through it';
  await judge('layer-imports', {
    'src/core/law/probe.ts': [
      ['export const a = (name: string) => import(name);', computed],
      ['export const b = (name: string) => import(`./${name}.js`);', computed],
      ["export const c = (name: string) => import('./' + name);", computed],
      ["export const d = () => import('./local.js');"],
      ['export const e = () => import(`./local.js`);'],
      ["export const f = () => global.fetch('/x');", fetches],
      ["export const g = () => globalThis?.fetch('/x');", fetches],
      ["export const h = () => global['fetch']('/x');", fetches],
      ['const { fetch: taken } = globalThis;', fetches],
      ['export const i = fetch;', fetches],
      ['export const j = { fetch };', fetches],
      ["export const k = (git: any) => git.fetch('origin');"],
      ["export const l = 'global.fetch(url) and import(name) in a string';"],
      ['// global.fetch(url) and import(name) in a comment'],
      ['export type M = typeof fetch;'],
    ],
    'src/steps/opening/probe.ts': [['export function own(wide: boolean): string[] {'], ["  const fetch = wide ? 'all' : 'one';"], ['  return [fetch];'], ['}']],
    'src/adapters/providers/probe.ts': [['export const ask = fetch;']],
    [runnerProbe()]: [['export const load = (file: string) => import(file);']],
  });
});

test('test 1582: pure-layers, a clock, a timer, a random source and the system are found under any name and through the global object; a name of the file, a type and a date made from a number pass', async () => {
  const step = '; an opening module takes what it needs as an argument';
  const review = '; a review module takes what it needs as an argument';
  await judge('pure-layers', {
    'src/steps/opening/probe.ts': [
      ['const later = setTimeout;', `starts a timer${step}`],
      ['export const a = { setInterval };', `starts a timer${step}`],
      ['export const b = global.setImmediate;', `starts a timer${step}`],
      ['export const c = Temporal.Now.instant();', `reads the clock${step}`],
      ['const Clock = Date;', `reads the clock${step}`],
      ['export const d = [Temporal];', `reads the clock${step}`],
      ['export const e = global.Date.now();', `reads the clock${step}`],
      ['const { performance: watch } = global;', `reads the clock${step}`],
      ['const { random } = Math;', `draws a random number${step}`],
      ['export const f = Math.random;', `draws a random number${step}`],
      ['export const l = new Date;', `reads the clock${step}`],
      ['export const m = new global.Date();', `reads the clock${step}`],
      ['export const n = global.Date();', `reads the clock${step}`],
      ['export const o = global.process.env;', `reads process${step}`],
      ["export const p = global['process'].platform;", `reads process${step}`],
      ["export const q = () => global.console.log('x');", `uses console${step}`],
      ['export const r = AbortSignal.timeout(5);', `starts a timer${step}`],
      ['export const s = new Intl.DateTimeFormat().format();', `reads the clock${step}`],
      ['export const t = navigator.hardwareConcurrency;', `reads navigator${step}`],
      ['export const u = (ms: number) => new global.Date(ms);'],
      ['export const v = (signal: AbortSignal) => signal instanceof AbortSignal && AbortSignal.any([signal]);'],
      ["export const w = (options: any) => [options.process, options.console, 'navigator'];"],
      ['export const g = (at: Date) => at instanceof Date;'],
      ['export const h = (ms: number) => new Date(ms);'],
      ["export const i = Temporal.PlainDate.from('2026-12-22');"],
      ['export const j = Math.max(1, 2);'],
      ['export type K = ReturnType<typeof setTimeout>;'],
    ],
    'src/core/review/probe.ts': [
      ["import { randomUUID as id } from 'node:crypto';", `draws a random number${review}`],
      ["import { randomInt } from './own.js';"],
      ['export const a = [id, randomInt];'],
    ],
    'src/steps/running/probe.ts': [['export const after = (setTimeout: unknown) => [setTimeout];']],
    'src/elsewhere/probe.ts': [['export const stray = new Date;', 'reads the clock; a source module takes what it needs as an argument']],
  });
});

// The patterns below source, each of which stands for a folder or, in the type tool, for src/ itself.
function inNoFolder(lawText: string, files: string[]): string[] {
  const { source } = (parse(lawText) as { types: { source: SourceType } }).types;
  const folders = Object.values(source.types).flatMap(({ paths }) => paths);
  return files.filter((file) => file.startsWith('src/') && !matchesAny(file, folders));
}

test('test 1583: every file of src/ stands in a folder the law gives a type of its own, so a file in a new folder, which may use nothing and could still hold a constant, is named', () => {
  seeRepository();
  const law = git(ROOT, 'show', 'HEAD:.lawcheck/law.yaml');
  const files = git(ROOT, 'ls-tree', '-r', '--name-only', 'HEAD').split('\n');
  assert.ok(files.includes('src/app/run.ts'), files.join('\n'));
  assert.deepEqual(inNoFolder(law, files), []);
  assert.deepEqual(inNoFolder(law, [...files, 'src/helpers/dates.ts']), ['src/helpers/dates.ts']);
});

test('test 1584: the composition reaches no adapter, the programs no command, and what opens the doors nothing but the adapters', async () => {
  const findings = await found(null, {
    'src/adapters/disk/door.ts': 'export const diskDoor = 1;\n',
    'src/commands/check/check.ts': 'export const check = 1;\n',
    'src/steps/opening/root.ts': 'export const locate = 1;\n',
    'src/app/door.ts': "import { diskDoor } from '../adapters/disk/door.js';\nexport const door = diskDoor;\n",
    'src/app/command.ts': "import { check } from '../commands/check/check.js';\nexport const command = check;\n",
    'src/shortcut.ts': "import { check } from './commands/check/check.js';\nexport const shortcut = check;\n",
    'src/adapters/reach.ts': "import { diskDoor } from './disk/door.js';\nimport { locate } from '../steps/opening/root.js';\nexport const reach = [diskDoor, locate];\n",
  });
  assert.deepEqual(findings.map(({ code, file, line, message }) => `${code} ${file}:${line} ${message}`).sort(), [
    'forbidden-use src/adapters/reach.ts:2 real-doors may not use opening (src/steps/opening/root.ts); its may_use is [adapter]',
    'forbidden-use src/app/door.ts:1 app may not use disk (src/adapters/disk/door.ts); its may_use is [app, command, step, output, core]',
    'forbidden-use src/shortcut.ts:1 tool may not use command (src/commands/check/check.ts); its may_use is [tool, app, step, adapter, output, core, protocol]',
  ]);
});

test('test 1590: the hook of the plugin uses its parts, and no part uses the hook or the tool', async () => {
  const findings = await found(null, {
    'src/core/text/words.ts': 'export const words = 1;\n',
    'plugin/hooks/lib/part.mjs': 'export const part = 1;\n',
    'plugin/hooks/hook.mjs': "import { part } from './lib/part.mjs';\nexport const hook = part;\n",
    'plugin/hooks/lib/back.mjs': "import { hook } from '../hook.mjs';\nexport const back = hook;\n",
    'plugin/hooks/lib/tool.mjs': "import { words } from '../../../src/core/text/words.ts';\nexport const tool = words;\n",
  });
  assert.deepEqual(findings.map(({ code, file, line, message }) => `${code} ${file}:${line} ${message}`).sort(), [
    'forbidden-use plugin/hooks/lib/back.mjs:1 plugin-part may not use plugin-program (plugin/hooks/hook.mjs); its may_use is [plugin-part]',
    'forbidden-use plugin/hooks/lib/tool.mjs:1 plugin-part may not use text (src/core/text/words.ts); its may_use is [plugin-part]',
  ]);
});

test('test 1653: a step of a portion reaches the steps that open a run and no step of the whole run', async () => {
  const findings = await found(null, {
    'src/steps/opening/work-files.ts': 'export const files = 1;\n',
    'src/steps/running/review-calls.ts': 'export const calls = 1;\n',
    'src/steps/running/portion/calls.ts': "import { calls } from '../review-calls.js';\nexport const more = calls;\n",
    'src/steps/running/portion/texts.ts': "import { files } from '../../opening/work-files.js';\nexport const texts = files;\n",
  });
  assert.deepEqual(findings.map(({ code, file, line, message }) => `${code} ${file}:${line} ${message}`), [
    'forbidden-use src/steps/running/portion/calls.ts:1 portion may not use running (src/steps/running/review-calls.ts); its may_use is [portion, opening, core]',
  ]);
  await judge('layer-imports', {
    'src/steps/running/portion/probe.ts': [
      ["import { join } from 'node:path';"],
      ["import { readFileSync } from 'node:fs';", 'imports node:fs, which portion may not; it may import from outside: node:path'],
    ],
  });
});

interface LawType {
  paths: string[];
  types?: Record<string, LawType>;
}

function looseEnds(lawText: string): string[] {
  const law = parse(lawText) as { rules: Record<string, { status?: string }>; types: Record<string, LawType> };
  const named = (types: Record<string, LawType>): string[] =>
    Object.entries(types).flatMap(([id, type]) => [...type.paths.filter((pattern) => !/[*?[{]/.test(pattern)).map((path) => `${id} lists ${path} by name`), ...named(type.types ?? {})]);
  return [...Object.entries(law.rules).filter(([, { status = 'enforced' }]) => status !== 'enforced').map(([id, { status }]) => `${id} is ${status}`), ...named(law.types)];
}

test('test 2470: every rule of the law is enforced, and the manifest, which is one file, is the only file a type lists by name', () => {
  seeRepository();
  const law = git(ROOT, 'show', 'HEAD:.lawcheck/law.yaml');
  assert.deepEqual(looseEnds(law), ['manifest lists package.json by name']);
  const loose = parse(law) as { rules: Record<string, object>; types: Record<string, LawType> };
  loose.rules['docs-state-facts'] = { ...loose.rules['docs-state-facts'], status: 'advisory' };
  loose.types.docs!.paths.push('README.md');
  assert.deepEqual(looseEnds(stringify(loose)), ['docs-state-facts is advisory', 'docs lists README.md by name', 'manifest lists package.json by name']);
});
