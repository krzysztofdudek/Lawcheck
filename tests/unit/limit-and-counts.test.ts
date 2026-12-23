import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { StepRecord } from '../../dist/adapters/machine/step-record.js';
import type { Doors } from '../../dist/app/run.js';
import { heapFull, tooManyLines } from '../../dist/core/report/errors.js';
import { machineBound, memoryCase, runBound } from '../../dist/core/report/limits.js';
import { settle } from '../../dist/core/settings/layers.js';
import { memoryError } from '../../dist/memory-error.js';
import { GIT_ENV, inTemp, newRepository, write } from '../acceptance/helpers.ts';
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
  const raise = 'ask the user to raise memory in .lawcheck/config.yaml (this machine allows 13926 MiB)';
  const other = 'run Lawcheck on a machine with more memory';
  const leave = 'leave a.ts out of the types whose files the script rule no-todo judges';
  const next = (found: 'file' | 'run', room: typeof below) => memoryError(found, { what, file: 'a.ts', command: 'check', room }).next;
  assert.equal(next('file', below), `${leave}, or ${raise}, then run lawcheck check again`);
  assert.equal(next('file', full), `${leave}, or ${other}, then run lawcheck check again`);
  assert.equal(next('run', below), `${raise}, then run lawcheck check again`);
  assert.equal(next('run', full), `${other}, then run lawcheck check again`);
  assert.equal(tooManyLines(what, 'a.ts', { lines: 9, room: below }).next, `${leave}, or ${raise}, then run lawcheck check again`);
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
