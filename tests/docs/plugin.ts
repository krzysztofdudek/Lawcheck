import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SCENARIO } from '../contract/docs-blocks.ts';
import type { Claims, Page } from '../contract/docs-blocks.ts';

export const claims: Claims = {
  'block 1 under "The Claude Code plugin"': SCENARIO,
  'block 1 under "SessionStart"': 'tests/acceptance/plugin-session.test.ts > S6-5: with a reviewer rule and no reviewer set, prime says so and the session start tells the user once',
};

const read = (path: string): unknown => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));

const SETUP_SENTENCES = [
  'You start it by typing `/lawcheck:setup`, or the agent starts it when you ask for a law in your own words.',
  'In a repository that already has a law, `/lawcheck:setup` alone says so and changes nothing.',
  'The skill writes down the code as it is. To redesign the code, use [Drawing Board](https://github.com/krzysztofdudek/DrawingBoard)',
];

export async function scenario(page: Page): Promise<void> {
  const text = readFileSync(new URL('../../docs/plugin.md', import.meta.url), 'utf8');
  const section = text.slice(text.indexOf('\n## The setup skill\n'), text.indexOf('\nNext: '));
  for (const sentence of SETUP_SENTENCES) assert.ok(section.includes(sentence), `the part "The setup skill" lacks "${sentence}"`);
  const marketplace = read('.claude-plugin/marketplace.json') as { name: string; plugins: { name: string; source: { path: string } }[] };
  const manifest = read('package.json') as { repository: { url: string } };
  const repository = /github\.com\/([^/]+\/[^/]+?)\.git$/.exec(manifest.repository.url)?.[1];
  assert.ok(repository, manifest.repository.url);
  const plugin = marketplace.plugins.find((entry) => entry.source.path === 'plugin');
  assert.ok(plugin, 'the marketplace lists the plugin of plugin/');
  assert.equal(page.text('block 1 under "The Claude Code plugin"'), [
    `claude plugin marketplace add ${repository}`,
    `claude plugin install ${plugin.name}@${marketplace.name}`,
  ].join('\n'));
}
