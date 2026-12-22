import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { lawcheck, makeR, makeSample, newRepository } from './helpers.ts';
import { json, PLUGIN, startInCursor, withBench } from './plugin-bench.ts';
import { NO_ROOT, started, toldByAgent } from './plugin-shared.ts';

test('test 970: the one hook of the Claude Code plugin is an event that Cursor maps, run as a command from the plugin', () => {
  const hooks = JSON.parse(readFileSync(join(PLUGIN, 'hooks', 'hooks.json'), 'utf8')).hooks;
  assert.deepEqual(Object.keys(hooks), ['SessionStart']);
  const [entry, ...others] = hooks.SessionStart.flatMap((group: { hooks: unknown[] }) => group.hooks);
  assert.deepEqual([entry.type, entry.command, entry.args[0], others], ['command', 'node', '${CLAUDE_PLUGIN_ROOT}/hooks/lawcheck-hook.mjs', []]);
});

test('test 971: in Cursor, the session start, run from the plugin\'s folder, finds the law in the workspace the input names', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const primed = (await lawcheck(s, ['prime'])).stdout.replace(/\n$/, '');
    json(await startInCursor(bench, s), started(primed), 'the session start');
    json(await startInCursor(bench, newRepository(join(dir, 'lawless'))), started(NO_ROOT), 'a workspace with no law');
  });
});

test('test 974: in Cursor, the message that no reviewer is set reaches the user through the agent', async () => {
  await withBench(async (bench, dir) => {
    const r = makeR(dir);
    rmSync(join(r, '.lawcheck/config.yaml'));
    const primed = (await lawcheck(r, ['prime'])).stdout.replace(/\n$/, '');
    json(await startInCursor(bench, r), started(toldByAgent(primed)));
  });
});
