import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lawcheck, makeSample } from '../acceptance/helpers.ts';
import { hook, json, PLUGIN, withBench } from '../acceptance/plugin-bench.ts';
import { SCENARIO } from '../contract/docs-blocks.ts';
import type { Claims, Page } from '../contract/docs-blocks.ts';

export const claims: Claims = {
  'block 1 under "1. Install Lawcheck"': SCENARIO,
  'block 1 under "2. Add the plugin"': SCENARIO,
  'block 1 under "3. Start a session"': SCENARIO,
};

const read = (path: string): any => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
const parts = (version: string): number => version.split('.').reduce((sum, part) => sum * 1000 + Number(part), 0);

export async function scenario(page: Page): Promise<void> {
  const manifest = read('package.json');
  assert.equal(read('plugin/.antigravity-plugin/plugin.json').name, 'lawcheck');
  assert.equal(page.text('block 1 under "1. Install Lawcheck"'), `$ npm install --global ${manifest.name}`);
  const repository = /github\.com\/([^/]+\/[^/]+?)\.git$/.exec(manifest.repository.url)?.[1];
  const added = new RegExp(`^agy plugin install https://github\\.com/${repository}/tree/v(\\d+\\.\\d+\\.\\d+)/plugin$`).exec(page.text('block 1 under "2. Add the plugin"'));
  // The tag is of the first release that holds the plugin, or of a later one.
  assert.ok(added !== null && parts(added[1]!) >= parts('0.3.0'), page.text('block 1 under "2. Add the plugin"'));

  await withBench(async (bench, dir) => {
    const repo = makeSample(dir);
    assert.equal(page.text('block 1 under "3. Start a session"'), '$ lawcheck prime');
    const primed = (await lawcheck(repo, ['prime'])).stdout.replace(/\n$/, '');
    const input = JSON.stringify({ hookEventName: 'SessionStart', cwd: repo, workspacePaths: [repo] });
    const run = await hook(bench, 'session-start', input, { expect: { host: 'antigravity', cwd: PLUGIN } });
    json(run, { injectSteps: [{ systemMessage: { systemMessage: primed } }] }, 'the session start gives the agent the text of prime');
  });
}
