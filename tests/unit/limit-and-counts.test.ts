import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { StepRecord } from '../../dist/adapters/machine/step-record.js';
import { openReader } from '../../dist/adapters/readers/rule-reads.js';
import { RUNES } from '../../dist/adapters/readers/runes.js';
import type { Doors } from '../../dist/app/run.js';
import { heapFull, tooManyLines } from '../../dist/core/report/errors.js';
import { machineBound, memoryCase, runBound } from '../../dist/core/report/limits.js';
import { settle } from '../../dist/core/settings/layers.js';
import { isData } from '../../dist/core/uses/not-read.js';
import { memoryError } from '../../dist/memory-error.js';
import { git, GIT_ENV, inTemp, newRepository, write } from '../acceptance/helpers.ts';
import { inside } from './run-inside.ts';

const MiB = 1024 * 1024;
const CONFIG = '.lawcheck/config.yaml';
const LOCAL = '.lawcheck/config.local.yaml';

test('test 2140: a run holds what the setting asks for, cut to 85 percent of the machine, or on a small one to what it leaves', () => {
  const allowed = (total: number) => machineBound(total * MiB) / MiB;
  assert.deepEqual([512, 1024, 1792, 1900, 4096, 16384].map(allowed), [256, 768, 1536, 1615, 3481, 13926]);
  const bound = (total: number, asked?: number) => runBound(total * MiB, asked === undefined ? undefined : asked * MiB) / MiB;
  assert.deepEqual([bound(16384), bound(16384, 512), bound(16384, 3072), bound(16384, 16384), bound(1024, 3072), bound(1024)], [1536, 512, 3072, 13926, 768, 768]);
  const read = { rss: 2000 * MiB, stepGrowth: 700 * MiB, available: null, total: 16384 * MiB };
  assert.equal(memoryCase(read), 'file');
  assert.equal(memoryCase({ ...read, asked: 3072 * MiB }), null);
  assert.equal(memoryCase({ ...read, rss: 3073 * MiB, asked: 3072 * MiB }), 'run');
  assert.equal(memoryCase({ ...read, rss: 600 * MiB, stepGrowth: null, asked: 512 * MiB }), 'run');
});

test('test 2141: memory is a whole number of MiB of at least 512 in the settings of the repository, and the settings of one machine do not take it', () => {
  const given = (text: string, file = CONFIG) => {
    const settled = settle([{ file, text }], {});
    return 'problems' in settled ? settled.problems.map(({ line, message }) => `${line} ${message}`) : settled.memory;
  };
  assert.equal(given('memory: 3072\n'), 3072);
  assert.equal(given('memory: 512\n'), 512);
  assert.equal(given('runner: npx\n'), null);
  for (const [value, said] of [['511', '511'], ['-1', '-1'], ['1536.5', '1536.5'], ['1e300', '1e+300'], ['.inf', 'Infinity'], ['3GB', 'the string "3GB"'], ['"3072"', 'the string "3072"'], ['true', 'true']]) {
    assert.deepEqual(given(`runner: npx\nmemory: ${value}\n`), [`2 memory takes a whole number of MiB of at least 512, not ${said}`]);
  }
  assert.equal((given('memory:\n') as string[]).length, 1);
  assert.equal((given('memory: [1]\n') as string[]).length, 1);
  assert.deepEqual(given('memory: 3072\n', LOCAL), [`1 memory is not read from ${LOCAL}; each machine takes what it has of the value in ${CONFIG}`]);
  assert.deepEqual(given('memroy: 3072\n'), ["1 unknown key 'memroy' at the top of the config (did you mean 'memory'?)"]);
});

const PLAIN = { '.lawcheck/law.yaml': 'lawcheck: 0.1.0\ntypes:\n  app:\n    paths: ["app/**"]\n', 'app/a.ts': 'export const a = 1;\n' };

// The config line of doctor on a machine with this much memory.
async function configLine(repo: string, total: number): Promise<string> {
  const machineOf = ({ machine }: Doors): Partial<Doors> => ({
    machine: { ...machine, memory: (asked) => ({ total: total * MiB, bound: runBound(total * MiB, asked === null ? undefined : asked * MiB), allowed: machineBound(total * MiB) }) },
  });
  const { stdout } = await inside(repo, ['doctor', '--base', 'main'], GIT_ENV, machineOf);
  return stdout.split('\n').find((line) => line.includes('  config  '))!;
}

test('test 2142: doctor prints the memory a run may hold, and whether the default, the setting or the machine says so', async () => {
  await inTemp(async (dir) => {
    const none = newRepository(join(dir, 'none'), PLAIN);
    const all = 'ok  config  no .lawcheck/config.yaml; every setting has its default; memory';
    assert.equal(await configLine(none, 16384), `${all} 1536 MiB (the default)`);
    assert.equal(await configLine(none, 1024), `${all} 768 MiB (this machine has 1024 MiB)`);
    const set = newRepository(join(dir, 'set'), { ...PLAIN, [CONFIG]: 'memory: 3072\n' });
    const line = 'ok  config  .lawcheck/config.yaml: no reviewer set; memory';
    assert.equal(await configLine(set, 16384), `${line} 3072 MiB (.lawcheck/config.yaml)`);
    assert.equal(await configLine(set, 2048), `${line} 1740 MiB (.lawcheck/config.yaml asks for 3072, and this machine has 2048 MiB)`);
  });
});

test('test 2143: the next line of memory-too-large leaves the setting to the user, names what the machine allows, and names another machine once the run holds that much', () => {
  const below = { bound: 1536 * MiB, allowed: 13926 * MiB };
  const full = { bound: 768 * MiB, allowed: 768 * MiB };
  const what = 'judging the files for the script rule no-todo';
  const raise = 'raise memory in .lawcheck/config.yaml (this machine allows 13926 MiB)';
  const other = 'run Lawcheck on a machine with more memory';
  const leave = 'ask the user to leave a.ts out of the types that list the rule no-todo';
  const next = (found: 'file' | 'run', room: typeof below) => memoryError(found, { what, file: 'a.ts', command: 'check', room }).next;
  assert.equal(next('file', below), `${leave}, or to ${raise}, then run lawcheck check again`);
  assert.equal(next('file', full), `${other}, or ${leave}, then run lawcheck check again`);
  assert.equal(next('run', below), `ask the user to ${raise}, then run lawcheck check again`);
  assert.equal(next('run', full), `${other}, then run lawcheck check again`);
  assert.equal(tooManyLines(what, 'a.ts', { lines: 9, room: below }).next, `${leave}, or to ${raise}, then run lawcheck check again`);
  assert.equal(heapFull(what, null).next, 'give Node more memory (NODE_OPTIONS=--max-old-space-size), then run lawcheck check again');
});

test('test 2144: a check, one by the law of a commit and explain --tree take the memory their settings give, and settings that do not parse leave explain --tree the default', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { ...PLAIN, [CONFIG]: 'memory: 700\n' });
    const heldBy = async (...args: string[]) => {
      const record = new StepRecord();
      const { code, stdout } = await inside(repo, args, GIT_ENV, () => ({ record }));
      assert.equal(code, 0, stdout);
      return record.memory().bound / MiB;
    };
    assert.equal(await heldBy('check', '--base', 'main'), 700);
    write(repo, CONFIG, 'memory: 800\n');
    assert.equal(await heldBy('check', '--base', 'main'), 800);
    assert.equal(await heldBy('check', '--base', 'main', '--law-from', 'main'), 700);
    assert.equal(await heldBy('explain', 'app/a.ts', '--tree'), 800);
    write(repo, CONFIG, 'memory: much\n');
    assert.equal(await heldBy('explain', 'app/a.ts', '--tree'), new StepRecord().memory().bound / MiB);
  });
});

test('test 2283: the trees kept for the rules of a run follow the memory it may hold, so a second rule has a file parsed again where no tree may be kept', async () => {
  const file = { path: 'app/a.ts', text: 'export const a = 1;\n' };
  const parsesWith = async (bound: number) => {
    let parses = 0;
    const createHost: typeof RUNES.createHost = (...given) => {
      const host = RUNES.createHost(...given);
      const parse = host.withParsedFile.bind(host);
      return Object.assign(host, { withParsedFile: (...asked: Parameters<typeof parse>) => (parses++, parse(...asked)) });
    };
    const record = Object.assign(new StepRecord(), { memory: () => ({ bound, allowed: bound }) });
    const bytes = Object.assign(() => Buffer.from(file.text), { startsBinary: () => false });
    const reader = openReader({ root: '/nowhere', files: [file.path], bytes, ownerOf: () => 'app', typeOf: () => 'app', record, threads: 1 }, { ...RUNES, createHost });
    for (const rule of ['one', 'two']) assert.equal((await reader.serve([file], `the script rule ${rule}`)('tree', file)).absent, null);
    return parses;
  };
  assert.deepEqual([await parsesWith(1536 * MiB), await parsesWith(0)], [1, 2]);
});

const LAW = 'lawcheck: 0.1.0\nignored: ["vendor/**"]\ntypes:\n  app:\n    paths: ["app/**"]\n    may_use: [app]\n';
const DATA = { 'app/a.json': '{}\n', 'app/README.md': '# a\n', 'app/a.sql': 'select 1;\n' };
const FULL = ['check', '--full', '--base', 'main'];

test('test 2150: documents and data files under a may_use list are in no count, and files of a language no reader reads are counted apart from the debt', async () => {
  await inTemp(async (dir) => {
    const quiet = newRepository(join(dir, 'quiet'), { '.lawcheck/law.yaml': LAW, 'app/a.ts': 'export const a = 1;\n', ...DATA });
    assert.equal((await inside(quiet, FULL, GIT_ENV)).stdout, 'lawcheck: PASS  nothing changed against main\n\ndebt (not from this change): none\n');
    const unread = newRepository(join(dir, 'unread'), { '.lawcheck/law.yaml': LAW, 'app/a.ts': "import '../gone.js';\nimport { b } from '../lib/b.js';\nexport const a = b;\n", 'app/A.dart': 'var a = 1;\n', 'app/B.dart': 'var b = 1;\n', 'lib/b.ts': 'export const b = 1;\n', ...DATA });
    const text = (await inside(unread, FULL, GIT_ENV)).stdout.split('\n');
    assert.equal(text[2], 'debt (not from this change): 1 finding in 1 file, 1 unresolved use, 2 files not read for uses');
    assert.match(text[3]!, /^app\/a\.ts:2 {2}warning\[forbidden-use\]/);
    assert.equal(text[5], '.lawcheck/law.yaml:4  warning[uses-not-read]  2 files of type app are not read for uses: 2 .dart');
    const report = JSON.parse((await inside(unread, [...FULL, '--json'], GIT_ENV)).stdout) as { summary: Record<string, number>; findings: { code: string; debt: boolean }[] };
    assert.deepEqual([report.summary.debt, report.summary.not_read, report.summary.warnings], [1, 2, 0]);
    assert.deepEqual(report.findings.map(({ code, debt }) => [code, debt]), [['forbidden-use', true], ['uses-not-read', true]]);
    assert.equal((await inside(unread, [...FULL, '--strict'], GIT_ENV)).stdout.split('\n')[0], 'lawcheck: FAIL  nothing changed against main, 1 error in debt');
  });
});

test('test 2151: a change that adds documents and data has no warning for them, and one that adds a file of a language no reader reads has one', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { '.lawcheck/law.yaml': LAW, 'app/a.ts': 'export const a = 1;\n' });
    git(repo, 'checkout', '-q', '-b', 'work');
    for (const [path, text] of Object.entries(DATA)) write(repo, path, text);
    assert.equal((await inside(repo, ['check', '--base', 'main'], GIT_ENV)).stdout, 'lawcheck: PASS  3 changed files (against main)\n');
    write(repo, 'app/A.dart', 'var a = 1;\n');
    const report = JSON.parse((await inside(repo, ['check', '--base', 'main', '--json'], GIT_ENV)).stdout) as { summary: Record<string, number> };
    assert.deepEqual([report.summary.warnings, report.summary.debt, report.summary.not_read], [1, 0, 0]);
  });
});

test('test 2152: doctor counts the code files with a type, the other files with one and the ignored files apart, and names no part that is 0', async () => {
  const typesOf = async (dir: string, files: Record<string, string>) => {
    const { stdout } = await inside(newRepository(dir, files), ['doctor', '--base', 'main'], GIT_ENV);
    return stdout.split('\n').find((line) => line.startsWith('ok  types'));
  };
  await inTemp(async (dir) => {
    const law = { '.lawcheck/law.yaml': LAW };
    const code = { 'app/a.ts': 'export {};\n', 'app/b.vue': '<template><p>b</p></template>\n', 'lib/c.ts': 'export {};\n' };
    assert.equal(await typesOf(join(dir, 'all'), { ...law, ...code, ...DATA, 'vendor/v.ts': 'export {};\n', 'vendor/w.md': '# w\n', 'docs.md': '# d\n' }), 'ok  types  2 of 3 code files have a type; 3 other files have one; 2 files are ignored');
    assert.equal(await typesOf(join(dir, 'one'), { ...law, 'app/a.ts': 'export {};\n', 'app/a.md': '# a\n', 'vendor/v.ts': 'export {};\n' }), 'ok  types  1 of 1 code file has a type; 1 other file has one; 1 file is ignored');
    assert.equal(await typesOf(join(dir, 'code'), { ...law, ...code }), 'ok  types  2 of 3 code files have a type');
    assert.equal(await typesOf(join(dir, 'data'), { ...law, ...DATA }), 'ok  types  3 files have a type, and none is code');
    assert.equal(await typesOf(join(dir, 'none'), law), 'ok  types  no file has a type');
  });
});

test('test 2153: a document or a data file is told by its ending, in any case of letters, and no other file is', () => {
  for (const path of ['a.json', 'A.JSON', 'x/package-lock.json', 'pnpm-lock.yaml', 'b.md', 'Cargo.lock', 'a.d.ts.map', 'q.graphql', 'logo.svg']) assert.ok(isData(path), path);
  for (const path of ['a.css', 'a.scss', 'a.html', 'a.mdx', 'a.proto', 'a.swift', 'a.dart', 'Makefile', '.env', '.json', 'json', 'a.json/b']) assert.ok(!isData(path), path);
});

test('test 2159: a check by the law of a folder takes the memory the settings of the repository give, and names the law of that folder at the files not read for uses, in the change and outside it', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { '.lawcheck/law.yaml': LAW, [CONFIG]: 'memory: 700\n', 'next/law.yaml': LAW, 'app/A.dart': 'var a = 1;\n' });
    const record = new StepRecord();
    const found = async (...more: string[]) => {
      const { stdout } = await inside(repo, [...FULL, '--law', 'next', '--json', ...more], GIT_ENV, () => ({ record }));
      return (JSON.parse(stdout) as { findings: { code: string; file: string; debt: boolean }[] }).findings.map(({ code, file, debt }) => [code, file, debt]);
    };
    assert.deepEqual(await found(), [['uses-not-read', 'next/law.yaml', true]]);
    assert.equal(record.memory().bound / MiB, 700);
    git(repo, 'checkout', '-q', '-b', 'work');
    write(repo, 'app/B.dart', 'var b = 1;\n');
    assert.deepEqual(await found(), [['uses-not-read', 'next/law.yaml', false], ['uses-not-read', 'next/law.yaml', true]]);
  });
});

test('test 2163: check --tap counts the files not read for uses in their own words, and no debt for them', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { '.lawcheck/law.yaml': LAW, 'app/a.ts': 'export const a = 1;\n', 'app/A.dart': 'var a = 1;\n', 'app/B.dart': 'var b = 1;\n' });
    const line = async () => (await inside(repo, ['check', '--tap', '--base', 'main'], GIT_ENV)).stdout.split('\n').find((one) => one.includes(' - uses-not-read'));
    assert.match((await line())!, /^not ok \d+ - uses-not-read # TODO 2 files not read for uses$/);
    git(repo, 'checkout', '-q', '-b', 'work');
    write(repo, 'app/C.dart', 'var c = 1;\n');
    assert.match((await line())!, /^not ok \d+ - uses-not-read # TODO 1 warning, 2 files not read for uses$/);
  });
});
