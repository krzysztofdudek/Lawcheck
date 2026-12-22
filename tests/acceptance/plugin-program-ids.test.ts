import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { platformSkip } from '../harness/tool.ts';
import { inTemp } from './helpers.ts';

const CHILD = fileURLToPath(new URL('plugin-program-ids-child.mjs', import.meta.url));
const WINDOWS = process.platform === 'win32';
// Posing as Windows on another system, the hook's own path to taskkill runs; a real Windows cannot pose as the others.
const OTHERS = WINDOWS ? [] : [process.platform];
const HOLDS = "require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 4000)'], { stdio: 'inherit', detached: true }).unref(); require('node:fs').writeFileSync(process.argv[1], 'left');";
const STAYS = 'setInterval(() => {}, 1000);';

type Seen = { ended: (string | number)[]; timedOut: boolean };

async function hookCall(platform: string, script: string, { limit = 30_000, stop = 'none' } = {}): Promise<Seen> {
  return inTemp(async (dir) => {
    let folder = dirname(process.execPath);
    if (!WINDOWS) {
      symlinkSync(process.execPath, join(dir, 'node.exe'));
      symlinkSync(process.execPath, join(dir, 'node'));
      folder = dir;
    }
    const pidFile = join(dir, 'left');
    writeFileSync(pidFile, '');
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'PATH'));
    const words = [CHILD, platform, String(limit), stop, pidFile, 'node', '-e', script, pidFile];
    const stdout = await new Promise<string>((done, fail) => execFile(process.execPath, words, { cwd: dir, env: { ...env, PATH: folder, PATHEXT: '.EXE' } }, (error, out) => (error ? fail(error) : done(out))));
    return JSON.parse(stdout) as Seen;
  });
}

test('test 1550: on Windows the hook ends nothing by the id of a program it has seen end, also while something still holds its output', async () => {
  assert.deepEqual(await hookCall('win32', ''), { ended: [], timedOut: false });
  assert.deepEqual(await hookCall('win32', HOLDS), { ended: [], timedOut: false });
});

test('test 1551: on Windows the deadline of a call whose program has ended ends nothing by its id', async () => {
  assert.deepEqual(await hookCall('win32', HOLDS, { limit: 1000 }), { ended: [], timedOut: true });
});

test('test 1552: on Windows a hook stopped by a signal ends nothing by the id of a program it has seen end', async () => {
  assert.deepEqual(await hookCall('win32', HOLDS, { stop: 'signal' }), { ended: [], timedOut: false });
});

test('test 1553: on Windows a program still running at the deadline is ended with its children, once', async () => {
  assert.deepEqual(await hookCall('win32', STAYS, { limit: 500 }), { ended: ['program'], timedOut: true });
});

test('test 1554: outside Windows the group of a program is still ended once when its end is seen', async () => {
  if (platformSkip('the whole test') !== null) return;
  for (const platform of OTHERS) {
    assert.deepEqual(await hookCall(platform, ''), { ended: ['program'], timedOut: false });
    assert.deepEqual(await hookCall(platform, HOLDS), { ended: ['program'], timedOut: false });
  }
});
