import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { facts } from '../../site/landing/facts.ts';
import { inTemp, lawcheck, newRepository, ROOT, write } from '../acceptance/helpers.ts';
import { blocksOf, SCENARIO } from '../contract/docs-blocks.ts';
import type { Claims, Page } from '../contract/docs-blocks.ts';

export const claims: Claims = {
  'block 1 under "Your AI agent must follow your rules."': SCENARIO,
  'block 1 under "Start in five steps"': SCENARIO,
  'block 1 under "The same story, file by file"': SCENARIO,
  'block 2 under "The same story, file by file"': SCENARIO,
  'block 3 under "The same story, file by file"': SCENARIO,
  'block 4 under "The same story, file by file"': SCENARIO,
};

const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const blockOf = (path: string, key: string): string => {
  const block = blocksOf(read(path)).find((b) => b.key === key);
  assert.ok(block, `${path} has ${key}`);
  return block.text;
};

const ORDERS = 'export const toReply = (id: string) => ({ status: 200, body: id });\n';
const CLIENTS = 'export const log = console.log; export const stripe = { refunds: { create: async (_: object) => {} } };\n';

type Types = Record<string, { types?: Types }>;
const count = (types: Types = {}): number => Object.values(types).reduce((n, type) => n + 1 + count(type.types), 0);

export async function scenario(page: Page): Promise<void> {
  const readme = read('README.md');

  const install = blockOf('docs/install.md', 'block 1 under "Install globally"');
  assert.equal(page.text('block 1 under "Your AI agent must follow your rules."'), install.replace(/^\$ /, ''), 'the install line under the picture');
  assert.equal(page.text('block 1 under "Start in five steps"').replace(/^ {3}/gm, ''), facts().hook.join('\n'), 'the commands of the git hook, which test 2497 runs');
  assert.ok(readme.includes(`Install the tool: \`${install.replace(/^\$ /, '')}\`.`), 'the install line of docs/install.md, which test 205 runs');
  assert.ok(readme.includes('`lawcheck docs quick-start` walks you to a finding by hand'), 'README.md sends a reader with no agent to the quick start');
  assert.deepEqual(read('docs/quick-start.md').match(/^## \d+\. /gm), ['## 1. ', '## 2. ', '## 3. ', '## 4. ', '## 5. ']);

  const plugin = blockOf('docs/plugin.md', 'block 1 under "The Claude Code plugin"').split('\n');
  assert.ok(readme.includes(`start a new agent session: ${plugin.map((line) => `\`${line}\``).join(' and ')}.`), 'the commands that docs/plugin.md builds from the marketplace');
  const line = blockOf('docs/other-agents.md', 'block 1 under "1. Add one line to the instructions file"');
  assert.ok(readme.includes(`one line in its instructions file, \`${line.replace(/`/g, '')}\`,`), 'the line of docs/other-agents.md, whose scenario follows it');

  const own = parse(read('.lawcheck/law.yaml')) as { rules: Record<string, unknown>; types: Types };
  const counted = `${Object.keys(own.rules).length} rules over ${count(own.types)} types`;
  assert.ok(readme.includes(`: ${counted},`), `README.md gives the count of Lawcheck's own law, which has ${counted}`);

  await inTemp(async (dir) => {
    const repo = newRepository(dir, {
      '.lawcheck/law.yaml': page.text('block 1 under "The same story, file by file"') + '\n',
      '.lawcheck/rules/no-refunds.mjs': page.text('block 3 under "The same story, file by file"') + '\n',
      'src/api/orders.ts': ORDERS,
      'src/core/clients.ts': CLIENTS,
      'src/core/cancel.ts': page.text('block 2 under "The same story, file by file"') + '\n',
    });
    const [command, ...output] = page.text('block 4 under "The same story, file by file"').split('\n');
    assert.equal(command, '$ lawcheck check src/core/cancel.ts');
    const check = await lawcheck(repo, command!.slice('$ lawcheck '.length).split(' '));
    assert.equal(check.code, 1, check.stdout);
    assert.equal(check.stdout, output.join('\n') + '\n');

    write(repo, 'src/core/talk.ts', '// stripe.refunds.create() belongs to billing.\nexport const note = "billing calls stripe.refunds.create()";\n');
    const talk = await lawcheck(repo, ['check', 'src/core/talk.ts']);
    assert.equal(talk.code, 0, talk.stdout);

    const prime = await lawcheck(repo, ['prime']);
    assert.equal(prime.code, 0, prime.stdout);
    assert.match(prime.stdout, /^Lawcheck checks this repository's code against its law/);

    const docs = await lawcheck(repo, ['docs', 'quick-start']);
    assert.equal(docs.code, 0, docs.stdout);
    assert.match(docs.stdout, /^# Quick start\n/);
  });
}
