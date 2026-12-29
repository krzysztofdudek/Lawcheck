import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { lawcheck, makeR, makeSample, newRepository, ROOT } from './helpers.ts';
import { hook, json, PLUGIN, withBench, type Bench } from './plugin-bench.ts';
import { NO_ROOT, toldByAgent } from './plugin-shared.ts';

const injected = (text: string) => ({ injectSteps: [{ systemMessage: { systemMessage: text } }] });

// The fields agy 1.6.5 gave the hook of a plugin at the start of a session, which it starts in the plugin's own folder.
function start(bench: Bench, input: Record<string, unknown>) {
  return hook(bench, 'session-start', JSON.stringify({ conversationId: 'c1', hookEventName: 'SessionStart', modelName: 'm', ...input }), { expect: { host: 'antigravity', cwd: PLUGIN } });
}

test('test 2687: in Antigravity CLI, the session start gives the law as a system message, from cwd or else from the first workspace', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const primed = (await lawcheck(s, ['prime'])).stdout.replace(/\n$/, '');
    json(await start(bench, { cwd: s, workspacePaths: [s] }), injected(primed), 'cwd');
    json(await start(bench, { cwd: '', workspacePaths: [s] }), injected(primed), 'the workspace');
    json(await start(bench, { cwd: '', workspacePaths: [] }), {}, 'neither');
    json(await start(bench, {}), {}, 'no field');
  });
});

test('test 2688: in Antigravity CLI, a folder with no law names /setup, and a missing reviewer is for the agent to tell', async () => {
  await withBench(async (bench, dir) => {
    json(await start(bench, { cwd: newRepository(dir) }), injected(NO_ROOT.replace('/lawcheck:setup', '/setup')), 'no law');
  });
  await withBench(async (bench, dir) => {
    const r = makeR(dir);
    rmSync(join(r, '.lawcheck/config.yaml'));
    const primed = (await lawcheck(r, ['prime'])).stdout.replace(/\n$/, '');
    json(await start(bench, { cwd: r }), injected(toldByAgent(primed)), 'no reviewer');
  });
});

test('test 2689: the files of the plugin for Antigravity CLI: its manifest and the hook at the root of the plugin, which only agy reads', () => {
  const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
  const claude = JSON.parse(readFileSync(join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8'));
  const manifest = JSON.parse(readFileSync(join(PLUGIN, '.antigravity-plugin', 'plugin.json'), 'utf8'));
  assert.deepEqual(manifest, { ...claude, version, description: claude.description.replace('Its skill, /lawcheck:setup,', 'Its skill, /setup,') });
  assert.deepEqual(Object.keys(manifest).sort(), ['author', 'description', 'homepage', 'keywords', 'license', 'name', 'repository', 'version']);
  assert.deepEqual(JSON.parse(readFileSync(join(PLUGIN, 'hooks.json'), 'utf8')), {
    lawcheck: { SessionStart: [{ type: 'command', command: 'node ./hooks/lawcheck-hook.mjs session-start --host antigravity', timeout: 30 }] },
  });
  for (const other of ['.codex-plugin', '.plugin']) assert.ok(typeof JSON.parse(readFileSync(join(PLUGIN, other, 'plugin.json'), 'utf8')).hooks === 'string', `${other} names its own hook file, so it never reads hooks.json`);
});
