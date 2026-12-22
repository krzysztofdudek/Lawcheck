import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lawcheck, makeSample, newRepository, ROOT } from './helpers.ts';
import { hook, json, PLUGIN, startInCodex, withBench } from './plugin-bench.ts';
import { NO_ROOT, SKILL, started } from './plugin-shared.ts';

test('test 920: the files of the plugin for Codex', () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const claude = JSON.parse(readFileSync(join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8'));
  const codex = JSON.parse(readFileSync(join(PLUGIN, '.codex-plugin', 'plugin.json'), 'utf8'));
  assert.deepEqual(codex, { ...claude, version: manifest.version, description: claude.description.replace('/lawcheck:setup', '$lawcheck:setup'), hooks: './hooks/codex.json' });
  assert.match(codex.description, /\$lawcheck:setup/);
  assert.equal(readFileSync(join(SKILL, 'agents', 'openai.yaml'), 'utf8'), 'policy:\n  allow_implicit_invocation: true\n');
  const ours = JSON.parse(readFileSync(join(PLUGIN, 'hooks', 'hooks.json'), 'utf8')).hooks.SessionStart[0].hooks[0];
  assert.deepEqual(JSON.parse(readFileSync(join(PLUGIN, 'hooks', 'codex.json'), 'utf8')), {
    hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/lawcheck-hook.mjs" session-start --host codex', timeout: ours.timeout }] }] },
  });
});

test('test 921: in Codex, the session start gives the agent the law, for every source', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const primed = (await lawcheck(s, ['prime'])).stdout.replace(/\n$/, '');
    for (const source of ['startup', 'resume', 'clear', 'compact']) json(await startInCodex(bench, s, source), started(primed), source);
  });
});

test('test 1015: in Codex, the message for a folder with no law names $lawcheck:setup, the command Codex has', async () => {
  await withBench(async (bench, dir) => {
    const repo = newRepository(dir);
    json(await startInCodex(bench, repo), started(NO_ROOT.replace('/lawcheck:setup', '$lawcheck:setup')), 'a repository without a law');
  });
});

test('test 924: a host the hook does not know fails the hook with one line', async () => {
  await withBench(async (bench, dir) => {
    const input = JSON.stringify({ session_id: 's1', cwd: dir, hook_event_name: 'SessionStart' });
    for (const host of ['cursor', 'Codex']) {
      const run = await hook(bench, 'session-start', input, { expect: { host, stderr: `Lawcheck plugin: unknown arguments '--host ${host}' after the event; the hook takes --host claude-code, --host codex or --host copilot there\n` } });
      assert.equal(run.stdout, '', host);
      assert.equal(run.code, 1, host);
    }
  });
});
