import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { lawcheck, makeR, makeSample, newRepository, ROOT } from './helpers.ts';
import { json, PLUGIN, startInCopilot, withBench } from './plugin-bench.ts';
import { NO_ROOT, SKILL_TEXT, toldByAgent } from './plugin-shared.ts';

const copilotContext = (text: string) => ({ additionalContext: text });

test('test 960: the files of the plugin for Copilot CLI', () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const claude = JSON.parse(readFileSync(join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8'));
  const copilot = JSON.parse(readFileSync(join(PLUGIN, '.plugin', 'plugin.json'), 'utf8'));
  assert.deepEqual(copilot, { ...claude, version: manifest.version, hooks: 'hooks/copilot.json' });
  const ours = JSON.parse(readFileSync(join(PLUGIN, 'hooks', 'hooks.json'), 'utf8')).hooks.SessionStart[0].hooks[0];
  assert.deepEqual(JSON.parse(readFileSync(join(PLUGIN, 'hooks', 'copilot.json'), 'utf8')), {
    version: 1,
    hooks: { sessionStart: [{ type: 'command', exec: 'node', args: ['${PLUGIN_ROOT}/hooks/lawcheck-hook.mjs', 'session-start', '--host', 'copilot'], timeoutSec: ours.timeout }] },
  });
});

test('test 961: in Copilot, the session start gives the law as additionalContext, for every source', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const primed = (await lawcheck(s, ['prime'])).stdout.replace(/\n$/, '');
    for (const source of ['new', 'startup', 'resume']) json(await startInCopilot(bench, s, source), copilotContext(primed), source);
  });
});

test('test 963: in Copilot, the session start asks the agent to tell the user once that no reviewer is set', async () => {
  await withBench(async (bench, dir) => {
    const r = makeR(dir);
    rmSync(join(r, '.lawcheck/config.yaml'));
    const primed = (await lawcheck(r, ['prime'])).stdout.replace(/\n$/, '');
    json(await startInCopilot(bench, r), copilotContext(toldByAgent(primed)), 'the first start');
    json(await startInCopilot(bench, r, 'resume'), copilotContext(primed), 'the same session again');
  });
});

test('test 1013: in Copilot, the message for a folder with no law names /lawcheck:setup, the command Copilot has', async () => {
  await withBench(async (bench, dir) => {
    json(await startInCopilot(bench, newRepository(dir)), copilotContext(NO_ROOT), 'a repository without a law');
  });
});

const SKILL_FRONTMATTER = /^---\nname: setup\ndescription: .+\n---\n/;

test('test 1014: the setup skill of the plugin for Copilot CLI sits in the skills folder Copilot reads, with no flag that keeps the agent from starting it', () => {
  const copilot = JSON.parse(readFileSync(join(PLUGIN, '.plugin', 'plugin.json'), 'utf8'));
  assert.equal('skills' in copilot, false, 'the manifest moves no skill out of skills/');
  assert.match(SKILL_TEXT('SKILL.md'), SKILL_FRONTMATTER);
  assert.match(copilot.description, /Its skill, \/lawcheck:setup,/);
  assert.deepEqual(readdirSync(join(PLUGIN, 'skills')), ['setup']);
});

test('test 1014: control, a skill file with the flag disable-model-invocation in its frontmatter is caught', () => {
  const text = SKILL_TEXT('SKILL.md');
  assert.doesNotMatch(text.replace(/^(---\nname: setup\ndescription: .+\n)/, '$1disable-model-invocation: true\n'), SKILL_FRONTMATTER);
  assert.doesNotMatch(text.replace(/^(---\nname: setup\n)/, '$1disable-model-invocation: true\n'), SKILL_FRONTMATTER);
});
