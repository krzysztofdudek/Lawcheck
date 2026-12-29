import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { git, inTemp, lawcheck, newRepository, ROOT, write } from '../acceptance/helpers.ts';
import { blocksOf, SCENARIO } from '../contract/docs-blocks.ts';
import type { Claims, Page } from '../contract/docs-blocks.ts';

const PNPM = '1. See what can stop a change that passed';
const PLUGIN = '2. Install 0.3.0 everywhere';

export const claims: Claims = Object.fromEntries([`block 1 under "${PNPM}"`, `block 2 under "${PNPM}"`, `block 1 under "${PLUGIN}"`].map((key) => [key, SCENARIO]));

const PAGE = 'packages/web/src/page.ts';
const LAW = 'lawcheck: 0.2.0\ntypes:\n  web:\n    paths: ["packages/web/src/**"]\n    may_use: [web]\n  db:\n    paths: ["packages/db/src/**"]\n';

const read = (path: string): string => readFileSync(`${ROOT}/${path}`, 'utf8');
const argv = (block: string): string[] => block.replace(/^\$ lawcheck /, '').split(' ');

function marketplaceCommands(): string {
  const marketplace = JSON.parse(read('.claude-plugin/marketplace.json')) as { name: string; plugins: { name: string; source: { path: string } }[] };
  const plugin = marketplace.plugins.find((entry) => entry.source.path === 'plugin');
  assert.ok(plugin, 'the marketplace lists the plugin of plugin/');
  return [`claude plugin marketplace update ${marketplace.name}`, `claude plugin update ${plugin.name}@${marketplace.name}`].join('\n');
}

export async function scenario(page: Page): Promise<void> {
  assert.equal(page.text(`block 1 under "${PLUGIN}"`), marketplaceCommands());
  const [command, output] = [1, 2].map((n) => page.text(`block ${n} under "${PNPM}"`)) as [string, string];
  await inTemp(async (dir) => {
    const repo = newRepository(dir, {
      '.lawcheck/law.yaml': LAW,
      'package.json': '{ "name": "shop", "private": true, "packageManager": "pnpm@10.0.0" }\n',
      'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
      'packages/web/package.json': '{ "name": "@shop/web" }\n',
      'packages/db/package.json': '{ "name": "@shop/db", "main": "src/index.ts" }\n',
      'packages/db/src/index.ts': 'export const rows = 1;\n',
      [PAGE]: 'export const page = 1;\n',
    });
    git(repo, 'checkout', '-q', '-b', 'change');
    write(repo, PAGE, "import { rows } from '@shop/db';\nexport const page = rows;\n");
    const run = await lawcheck(repo, argv(command));
    assert.deepEqual([run.code, run.stdout], [1, `${output}\n`], command);
  });
}
