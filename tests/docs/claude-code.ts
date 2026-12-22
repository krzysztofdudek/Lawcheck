import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lawcheck, makeSample } from '../acceptance/helpers.ts';
import { json, Session, withBench } from '../acceptance/plugin-bench.ts';
import { SCENARIO } from '../contract/docs-blocks.ts';
import type { Claims, Page } from '../contract/docs-blocks.ts';

export const claims: Claims = {
  'block 1 under "1. Install Lawcheck"': SCENARIO,
  'block 1 under "2. Add the plugin"': SCENARIO,
  'block 1 under "3. Start a session"': SCENARIO,
  'block 1 under "5. Let the agent write the first law"': SCENARIO,
};

const read = (path: string): any => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));

export async function scenario(page: Page): Promise<void> {
  const manifest = read('package.json');
  const marketplace = read('.claude-plugin/marketplace.json');
  const plugin = marketplace.plugins.find((entry: { source: { path: string } }) => entry.source.path === 'plugin');
  const id = `${plugin.name}@${marketplace.name}`;
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/, 'a stable version, which npm installs with no tag');
  assert.equal(page.text('block 1 under "1. Install Lawcheck"'), `$ npm install --global ${manifest.name}`);
  const repository = /github\.com\/([^/]+\/[^/]+?)\.git$/.exec(manifest.repository.url)?.[1];
  assert.equal(page.text('block 1 under "2. Add the plugin"'), `claude plugin marketplace add ${repository}\nclaude plugin install ${id}`);

  const skill = readFileSync(new URL('../../plugin/skills/setup/SKILL.md', import.meta.url), 'utf8');
  const step = readFileSync(new URL('../../docs/claude-code.md', import.meta.url), 'utf8').split('\n## 5. Let the agent write the first law\n')[1]!.split('\n## ')[0]!;
  assert.ok(step.includes('Both go to files beside the law, `.lawcheck/advice.md` and `.lawcheck/target.md`, and nothing in them is law until you say yes to one item or one step'), 'the step says where advice and a target go and that they are no law');
  assert.equal(page.text('block 1 under "5. Let the agent write the first law"'), `/${plugin.name}:${/^name: (\S+)$/m.exec(skill)?.[1]}`, 'the command names the plugin and its skill');

  await withBench(async (bench, dir) => {
    const repo = makeSample(dir);
    assert.equal(page.text('block 1 under "3. Start a session"'), '$ lawcheck prime');
    const primed = (await lawcheck(repo, ['prime'])).stdout.replace(/\n$/, '');
    json(await new Session(bench, repo).start(), { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: primed } }, 'the session start gives the agent the text of prime');
  });
}
