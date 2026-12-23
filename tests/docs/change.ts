import assert from 'node:assert/strict';
import { git, inTemp, lawcheck, newRepository, write } from '../acceptance/helpers.ts';
import { EXAMPLE, onBranch, PARSE, parse } from '../acceptance/old-findings-shared.ts';
import { SCENARIO, shows } from '../contract/docs-blocks.ts';
import type { Claims, Page } from '../contract/docs-blocks.ts';
import { commands } from './write-a-reviewer-rule.ts';

const READ = 'tests/acceptance/docs.test.ts > test 129: every page holds what section 7 asks, and its examples are real';

export const claims: Claims = {
  'block 1 under "The base"': READ,
  'block 1 under "--full and debt"': READ,
  'block 1 under "Old findings and new ones"': SCENARIO,
  'block 2 under "Old findings and new ones"': SCENARIO,
  'block 3 under "Old findings and new ones"': SCENARIO,
  'block 1 under "When the old text cannot be compared"': SCENARIO,
  'block 1 under "Rules about the whole project"': 'tests/acceptance/project-rules.test.ts > test 2171: what the base broke blocks a change that is not to blame, and one with no file in it, and a note says that it may be older',
  'block 1 under "The limits of a plain check"': SCENARIO,
  'block 1 under "The law of the base"': SCENARIO,
  'block 1 under "Waivers a change adds"': 'tests/acceptance/waivers.test.ts > test 850: check names a waiver the change adds, in text and in JSON, and not one the base already holds',
};

const LAW = (rules: string) => `lawcheck: 0.1.0

rules:
  no-console:
    why: Only the command layer writes to the terminal.

types:
  source:
    paths: ["src/**/*.ts"]
    types:
      library:
        paths: ["src/core/**"]
${rules}`;

async function oldFindings(page: Page): Promise<void> {
  const block = (at: number) => page.text(`block ${at} under "Old findings and new ones"`);
  const [command] = commands(block(1));
  await onBranch({ ...EXAMPLE, [PARSE]: parse(80, 3) }, async (repo) => {
    for (const [length, numbers, code, shown] of [[85, 4, 1, 2], [75, 3, 0, 3]] as const) {
      write(repo, PARSE, parse(length, numbers));
      const run = await lawcheck(repo, command!.slice(1));
      assert.deepEqual([run.code, run.stdout], [code, `${block(shown)}\n`]);
    }
  });
  const rule = "export function check({ files: [file] }) {\n  if (file.text.includes('old')) throw new Error('old');\n  return [{ message: 'found' }];\n}\n";
  const files = { '.lawcheck/law.yaml': LAW('        rules: [no-console]\n').replace('src/core/**', 'src/**'), '.lawcheck/rules/no-console.mjs': rule };
  await onBranch({ ...files, 'src/a.ts': 'old\n' }, async (repo) => {
    write(repo, 'src/a.ts', 'new\n');
    shows((await lawcheck(repo, ['check', '--base', 'main'])).stdout, page.text('block 1 under "When the old text cannot be compared"'));
  });
}

export async function scenario(page: Page): Promise<void> {
  await oldFindings(page);
  await inTemp(async (dir) => {
    const repo = newRepository(dir, {
      '.lawcheck/law.yaml': LAW('        rules: [no-console]\n'),
      '.lawcheck/rules/no-console.mjs': 'export function check() {\n  return [];\n}\n',
      'src/core/price.ts': 'export const price = 1;\n',
    });
    git(repo, 'checkout', '-q', '-b', 'work');
    write(repo, '.lawcheck/law.yaml', LAW(''));
    const run = await lawcheck(repo, ['check', '--base', 'main']);
    assert.equal(run.code, 0, run.stdout);
    shows(run.stdout, page.text('block 1 under "The limits of a plain check"'));
    const from = await lawcheck(repo, ['check', '--base', 'main', '--law-from', 'main']);
    assert.equal(from.code, 0, from.stdout);
    shows(from.stdout, page.text('block 1 under "The law of the base"'));
  });
}
