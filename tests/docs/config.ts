import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { parseConfig, settle } from '../../dist/core/settings/layers.js';
import { SCENARIO } from '../contract/docs-blocks.ts';
import type { Claims, Page } from '../contract/docs-blocks.ts';

const READ = 'tests/acceptance/docs.test.ts > test 129: every page holds what section 7 asks, and its examples are real';

const MACHINE = 'tests/acceptance/reviewer-config.test.ts > test 1391: doctor and explain name the reviewer in force and the place of each value';

const NAMED = 'tests/acceptance/reviewers.test.ts > test 2641: each rule reaches the reviewer it names, with its own address, key and model, and the default takes the rest';

export const claims: Claims = {
  'block 1 under "Settings"': READ,
  'block 1 under "reviewer"': READ,
  'block 2 under "reviewer"': READ,
  'block 1 under "Keys and values Lawcheck refuses"': SCENARIO,
  'block 2 under "Keys and values Lawcheck refuses"': SCENARIO,
  'block 3 under "Keys and values Lawcheck refuses"': SCENARIO,
  'block 1 under "On one machine"': MACHINE,
  'block 2 under "On one machine"': MACHINE,
  'block 1 under "runner"': READ,
  'block 1 under "Several reviewers"': SCENARIO,
  'block 2 under "Several reviewers"': NAMED,
  'block 1 under "memory"': SCENARIO,
  'block 2 under "runner"': SCENARIO,
  'block 3 under "runner"': SCENARIO,
};

const REFUSED: [string, string, RegExp][] = [
  ['block 1 under "Keys and values Lawcheck refuses"', 'keys', /in the environment$/],
  ['block 2 under "Keys and values Lawcheck refuses"', 'endpoint', /LAWCHECK_REVIEWER_ENDPOINT$/],
  ['block 3 under "Keys and values Lawcheck refuses"', 'temperature', /does not go with the provider/],
];

export async function scenario(page: Page): Promise<void> {
  const settled = settle([{ file: '.lawcheck/config.yaml', text: page.text('block 1 under "memory"') }], {});
  assert.equal('memory' in settled && settled.memory, 3072);
  const several = settle([{ file: '.lawcheck/config.yaml', text: page.text('block 1 under "Several reviewers"') }], {});
  assert.deepEqual('named' in several && [...(several.named?.keys() ?? [])], ['quick', 'careful']);
  const messages = new Set<string>();
  for (const [key, refused, says] of REFUSED) {
    const text = page.text(key);
    const read = parseConfig(text);
    assert.ok('problems' in read, `${key} is refused`);
    assert.equal(read.problems.length, 1, key);
    const [problem] = read.problems;
    assert.equal(problem!.line, text.split('\n').findIndex((line) => line.trim().startsWith(`${refused}:`)) + 1, `${key} is refused at the line of ${refused}`);
    assert.match(problem!.message, says, key);
    messages.add(problem!.message);
  }
  assert.equal(messages.size, 3, 'each of the three cases has a message of its own');
  const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { name: string; dependencies: Record<string, string> };
  const runes = Object.keys(manifest.dependencies).filter((name) => name.endsWith('/runes'));
  assert.equal(runes.length, 1, 'the library of the readers');
  assert.deepEqual(parse(page.text('block 2 under "runner"')), { npmPreapprovedPackages: [manifest.name, runes[0]] });
  assert.deepEqual(parse(page.text('block 3 under "runner"')), { minimumReleaseAgeExclude: [manifest.name, runes[0]] });
}
