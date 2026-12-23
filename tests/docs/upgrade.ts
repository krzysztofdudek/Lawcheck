import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { git, inTemp, lawcheck, newRepository, ROOT, write } from '../acceptance/helpers.ts';
import { blocksOf, SCENARIO } from '../contract/docs-blocks.ts';
import type { Claims, Page } from '../contract/docs-blocks.ts';

const STRICT = '1. Decide how strict the gate stays';
const PLUGIN = '5. Update the plugin';
const OLD = '6. See the old findings';

export const claims: Claims = Object.fromEntries(
  [
    ...[1, 2, 3, 4, 5].map((n) => `block ${n} under "${STRICT}"`),
    `block 1 under "${PLUGIN}"`,
    ...[1, 2].map((n) => `block ${n} under "${OLD}"`),
  ].map((key) => [key, SCENARIO]),
);

const ADOPT = 'docs/adopt-in-an-existing-repository.md';
const REPORT = 'src/core/report.ts';
const TAX = "export function tax(cents: number): number {\n  console.warn('tax', cents);\n  return Math.round(cents * 0.2);\n}\n";
const SECOND_CALL = "\nexport const loud = () => console.log('loud');\n";

const read = (path: string): string => readFileSync(`${ROOT}/${path}`, 'utf8');
const argv = (block: string): string[] => block.replace(/^\$ lawcheck /, '').split(' ');

// The page says the repository has the law and the rule of another page, so the scenario takes both from there.
function adopted(key: string): string {
  const block = blocksOf(read(ADOPT)).find((b) => b.key === key);
  assert.ok(block, `${ADOPT} has ${key}`);
  return `${block.text}\n`;
}

function marketplaceCommands(): string {
  const marketplace = JSON.parse(read('.claude-plugin/marketplace.json')) as { name: string; plugins: { name: string; source: { path: string } }[] };
  const plugin = marketplace.plugins.find((entry) => entry.source.path === 'plugin');
  assert.ok(plugin, 'the marketplace lists the plugin of plugin/');
  return [`claude plugin marketplace update ${marketplace.name}`, `claude plugin update ${plugin.name}@${marketplace.name}`].join('\n');
}

export async function scenario(page: Page): Promise<void> {
  assert.equal(page.text(`block 1 under "${PLUGIN}"`), marketplaceCommands());
  const [report, plain, passes, named, fails] = [1, 2, 3, 4, 5].map((n) => page.text(`block ${n} under "${STRICT}"`)) as [string, string, string, string, string];
  const [before] = report.split('\n\nexport const unit');
  await inTemp(async (dir) => {
    const repo = newRepository(dir, {
      '.lawcheck/law.yaml': adopted('block 1 under "9. Make the rule enforced"'),
      '.lawcheck/rules/no-console.mjs': adopted('block 1 under "3. Write the rule"'),
      [REPORT]: `${before}\n`,
      'src/core/tax.ts': TAX,
    });
    git(repo, 'checkout', '-q', '-b', 'unit');
    write(repo, REPORT, `${report}\n`);
    const shows = async (command: string, code: number, output: string): Promise<void> => {
      const run = await lawcheck(repo, argv(command));
      assert.deepEqual([run.code, run.stdout], [code, `${output}\n`], command);
    };
    await shows(plain, 0, passes);
    await shows(named, 1, fails);
    await shows(page.text(`block 1 under "${OLD}"`), 0, page.text(`block 2 under "${OLD}"`));
    const strict = await lawcheck(repo, ['check', '--strict', '--base', 'main']);
    assert.deepEqual([strict.code, strict.stdout.split('\n')[0]], [1, 'lawcheck: FAIL  1 changed file (against main), 2 errors in debt']);
    write(repo, REPORT, `${report}\n${SECOND_CALL}`);
    const second = await lawcheck(repo, argv(plain));
    assert.deepEqual([second.code, second.stdout.split('\n')[0]], [1, 'lawcheck: FAIL  1 error in 1 changed file (against main), 1 finding in debt']);
  });
}
