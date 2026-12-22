import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lawcheck, makeSample } from '../acceptance/helpers.ts';
import { json, startInCodex, withBench } from '../acceptance/plugin-bench.ts';
import { SCENARIO } from '../contract/docs-blocks.ts';
import type { Claims, Page } from '../contract/docs-blocks.ts';

export const claims: Claims = {
  'block 1 under "1. Install Lawcheck"': SCENARIO,
  'block 1 under "2. Add the plugin"': SCENARIO,
  'block 1 under "3. Start a session"': SCENARIO,
};

const read = (path: string): any => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));

export async function scenario(page: Page): Promise<void> {
  const manifest = read('package.json');
  const marketplace = read('.claude-plugin/marketplace.json');
  const plugin = marketplace.plugins.find((entry: { source: { path: string } }) => entry.source.path === 'plugin');
  assert.equal(read('plugin/.codex-plugin/plugin.json').name, plugin.name);
  assert.equal(page.text('block 1 under "1. Install Lawcheck"'), `$ npm install --global ${manifest.name}`);
  const repository = /github\.com\/([^/]+\/[^/]+?)\.git$/.exec(manifest.repository.url)?.[1];
  assert.equal(page.text('block 1 under "2. Add the plugin"'), `codex plugin marketplace add ${repository}\ncodex plugin add ${plugin.name}@${marketplace.name}`);

  await withBench(async (bench, dir) => {
    const repo = makeSample(dir);
    assert.equal(page.text('block 1 under "3. Start a session"'), '$ lawcheck prime');
    const primed = (await lawcheck(repo, ['prime'])).stdout.replace(/\n$/, '');
    json(await startInCodex(bench, repo), { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: primed } }, 'the session start gives the agent the text of prime');
  });
}
