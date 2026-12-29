import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { blocksOf } from '../contract/docs-blocks.ts';
import { git, inTemp, lawcheck, newRepository, ROOT, write } from './helpers.ts';
import { SKILL_TEXT } from './plugin-shared.ts';

const pageOf = (id: string): string => readFileSync(join(ROOT, 'docs', `${id}.md`), 'utf8');

function block(id: string, key: string): string {
  const found = blocksOf(pageOf(id)).find((one) => one.key === key);
  assert.ok(found, `docs/${id}.md has no ${key}`);
  return found.text;
}

// A project with nothing in it yet: git is there, with no commit and no code.
function unborn(repo: string): string {
  mkdirSync(repo, { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  return repo;
}

const lawOfPage = (): string => `${block('new-project', 'block 1 under "2. Write a small law"')}\n`;
const commandOf = (key: string): string[] => block('new-project', key).replace(/^\$ lawcheck /, '').split(' ');

test('test 2750: the law of the small game is valid in a repository with no commit, where a breach is forbidden-use, the right file passes and a file of no type is untyped-file', () =>
  inTemp(async (dir) => {
    const project = unborn(join(dir, 'project'));
    assert.equal((await lawcheck(project, ['init'])).code, 0);
    write(project, '.lawcheck/law.yaml', lawOfPage());
    const proof = unborn(join(dir, 'proof'));
    cpSync(join(project, '.lawcheck'), join(proof, '.lawcheck'), { recursive: true });
    write(proof, 'src/screens/menu.ts', 'export const menu = 1;\n');
    write(proof, 'src/rules/score.ts', 'export const score = 1;\n');
    write(proof, 'src/rules/breaks.ts', "import { menu } from '../screens/menu';\nexport const a = menu;\n");
    write(proof, 'src/saving/save.ts', "import { score } from '../rules/score';\nexport const b = score;\n");
    write(proof, 'src/net/send.ts', 'export const c = 1;\n');
    const [check] = commandOf('block 1 under "3. Prove it"');
    const breaking = await lawcheck(proof, [check!, 'src/rules/breaks.ts']);
    assert.match(breaking.stdout, /^src\/rules\/breaks\.ts:1 {2}error\[forbidden-use\]/m);
    assert.equal(breaking.code, 1);
    const right = await lawcheck(proof, [check!, 'src/saving/save.ts']);
    assert.equal(right.code, 0, right.stdout);
    const stray = await lawcheck(proof, [check!, 'src/net/send.ts']);
    assert.match(stray.stdout, /error\[untyped-file\]/);
    assert.equal(stray.code, 1);
  }));

test('test 2751: each command of the page for a project with no code runs in a repository with no code and no commit', () =>
  inTemp(async (dir) => {
    const project = unborn(dir);
    assert.equal((await lawcheck(project, ['init'])).code, 0);
    write(project, '.lawcheck/law.yaml', lawOfPage());
    const full = await lawcheck(project, commandOf('block 2 under "2. Write a small law"'));
    assert.equal(full.code, 0, full.stdout);
    const alone = await lawcheck(project, ['guard']);
    assert.equal(alone.code, 0, alone.stdout);
    const hook = await lawcheck(project, ['guard', 'commit'], {}, { expect: { writes: ['.githooks/pre-commit', '.githooks/.gitattributes', '.githooks/', '.git/config'] } });
    assert.equal(hook.code, 0, hook.stdout);
  }));

test('test 2752: the setup page and the skill have every setup ask who runs the check, run lawcheck guard on a yes, and write no job by hand', () => {
  const setup = pageOf('agent-setup');
  for (const command of ['lawcheck docs new-project', 'lawcheck guard commit', 'lawcheck guard ci --law both', '**Who runs the check**']) assert.ok(setup.includes(command), command);
  assert.ok(pageOf('new-project').includes('**Who runs the check**'));
  assert.ok(pageOf('guard').includes('> **Who runs the check**: nothing does it by itself yet.'));
  assert.ok(SKILL_TEXT('SKILL.md').includes('**Who runs the check** is one more question of step 10'));
  for (const text of [setup, pageOf('new-project'), SKILL_TEXT('SKILL.md')]) assert.doesNotMatch(text, /A CI job the user asks for|write the job of that page|lawcheck\.yml/i);
});

test('test 2753: the guide to types gives the entry of a module a type of its own, and its law allows the entry and forbids what lies behind it', () =>
  inTemp(async (dir) => {
    const repo = newRepository(dir, {
      '.lawcheck/law.yaml': `lawcheck: 0.1.0\n\n${block('types-for-a-project', 'block 1 under "A type for the entry of a module"')}\n`,
      'src/billing/index.ts': "export { rate } from './rate';\n",
      'src/billing/rate.ts': 'export const rate = 1;\n',
      'src/orders/through.ts': "import { rate } from '../billing/index';\nexport const a = rate;\n",
      'src/orders/behind.ts': "import { rate } from '../billing/rate';\nexport const b = rate;\n",
    });
    assert.equal((await lawcheck(repo, ['check', 'src/orders/through.ts'])).code, 0);
    const behind = await lawcheck(repo, ['check', 'src/orders/behind.ts']);
    assert.match(behind.stdout, /error\[forbidden-use\]/);
    assert.equal(behind.code, 1);
  }));
