import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { git, inTemp, lawcheck, newRepository, read, setRule, withR, withSample, withU, write } from './helpers.ts';
import { exampleText } from '../harness/examples.ts';

const PRIME_S = exampleText('prime-s');

const REVIEW = '- not-reviewed: fix every other finding first, then run lawcheck check --review';
const WIDEN = ['- widening may_use', '- adding a pattern to ignored, or taking one from required'];
const AGAIN = '- lawcheck check --review --again, or --max-calls above reviewer.max_calls';
const TRY_REVIEWER = '- try a reviewer rule on one file: lawcheck try <rule> <file>, with --dry-run first, since each file pays one call';

// The text of prime for the sample, with the lines a law with reviewer rules or may_use adds to it.
function said(reviewers: boolean, mayUse: boolean, counts = '4 types, 2 rules'): string {
  const lines = PRIME_S.replace('4 types, 2 rules', counts).split('\n');
  const before = (line: string, ...added: string[]) => lines.splice(lines.findIndex((l) => l.startsWith(line)), 0, ...added);
  if (reviewers) before('- A check blocks on what your change brings', REVIEW);
  if (mayUse) before('- any edit of', ...WIDEN);
  if (reviewers) {
    before('- any edit of', AGAIN);
    before('More: lawcheck docs', TRY_REVIEWER);
    const at = lines.indexOf(TRY_REVIEWER);
    [lines[at - 1], lines[at]] = [TRY_REVIEWER, ''];
  }
  return lines.join('\n');
}

// With a law that cannot be read there is nothing to count, so every line stands.
const UNREAD = said(true, true).replace(' The law here: 4 types, 2 rules.', '');
const NO_LAW = 'Lawcheck is installed, and this directory has no law (.lawcheck/law.yaml here or above).\nStart one only when the user asks for a law here, and then follow lawcheck docs agent-setup.\n';
const TEST_17 = [
  'lawcheck: ERROR  1 error',
  '',
  ".lawcheck/law.yaml:8  error[law-invalid]  unknown key 'statuss' in rule 'no-todo' (did you mean 'status'?)",
  '  why:  a misspelled key changes the law without a word',
  '',
  'next: fix .lawcheck/law.yaml, then run lawcheck prime again',
  '',
].join('\n');

const points = (text: string) => [...text].length;

test('test 100: prime in S, its JSON, and from a subdirectory', async () => {
  await withSample(async (s) => {
    const run = await lawcheck(s, ['prime']);
    assert.equal(run.stdout, PRIME_S);
    assert.equal(run.code, 0);
    const json = await lawcheck(s, ['prime', '--json']);
    assert.deepEqual(JSON.parse(json.stdout), { schema: 'lawcheck-prime/0', text: PRIME_S, characters: points(PRIME_S) });
    assert.equal(json.code, 0);
    const below = await lawcheck(join(s, 'src/core'), ['prime']);
    assert.equal(below.stdout, PRIME_S);
    assert.equal(below.code, 0);
  });
});

test('test 101: prime in R and in U', async () => {
  await withR(async (r) => {
    const run = await lawcheck(r, ['prime']);
    assert.equal(run.stdout, said(true, false, '4 types, 3 rules'));
    assert.equal(run.code, 0);
  });
  await withU(async (u) => {
    const run = await lawcheck(u, ['prime']);
    assert.equal(run.stdout, said(false, true));
    assert.equal(run.code, 0);
  });
});

test('test 1021: prime names lawcheck explain <path> --tree where it speaks of script rules', async () => {
  await withSample(async (s) => {
    const run = await lawcheck(s, ['prime']);
    assert.ok(run.stdout.includes('lawcheck try --rule-file <file> --types <ids>. Before a script rule reads the syntax tree, run lawcheck explain <path> --tree on a real file of that language'));
  });
});

test('R-151: prime says that git ignores .lawcheck/law.yaml when no commit can carry the law, and says nothing of a law git tracks or does not ignore', async () => {
  const ignored = 'Git ignores .lawcheck/law.yaml, so no commit carries the law and no other checkout has it; tell the user once, and git check-ignore -v .lawcheck/law.yaml shows the line that ignores it';
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { '.gitignore': '.lawcheck\n' });
    assert.equal((await lawcheck(repo, ['init'])).code, 0);
    const run = await lawcheck(repo, ['prime']);
    const lines = run.stdout.split('\n');
    assert.ok(lines[0]!.endsWith(' The law here: 0 types, 0 rules.'), run.stdout);
    assert.equal(lines[1], ignored, run.stdout);
    assert.equal(run.code, 0);
    const json = await lawcheck(repo, ['prime', '--json']);
    assert.ok((JSON.parse(json.stdout) as { text: string }).text.includes(`\n${ignored}\n`), json.stdout);
    write(repo, '.gitignore', '');
    const seen = await lawcheck(repo, ['prime']);
    assert.ok(!seen.stdout.includes('Git ignores'), seen.stdout);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'law');
    write(repo, '.gitignore', '.lawcheck\n');
    const tracked = await lawcheck(repo, ['prime']);
    assert.ok(!tracked.stdout.includes('Git ignores'), tracked.stdout);
  });
});

test('test 102: prime without a law', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir);
    const run = await lawcheck(repo, ['prime']);
    assert.equal(run.stdout, NO_LAW);
    assert.equal(run.code, 0);
  });
  await inTemp(async (dir) => {
    const run = await lawcheck(dir, ['prime']);
    assert.equal(run.stdout, NO_LAW);
    assert.equal(run.code, 0);
  });
});

test('test 103: a law that cannot be read', async () => {
  await withSample(
    async (s) => {
      const run = await lawcheck(s, ['prime']);
      assert.equal(run.stdout, UNREAD + '\n' + TEST_17);
      assert.equal(run.code, 2);
      const json = await lawcheck(s, ['prime', '--json']);
      assert.equal(JSON.parse(json.stdout).schema, 'lawcheck-error/1');
      assert.equal(json.code, 2);
    },
    { onMain: (s) => write(s, '.lawcheck/law.yaml', read(s, '.lawcheck/law.yaml').replace('    status: advisory', '    statuss: advisory')) },
  );
  await withSample(
    async (s) => {
      const run = await lawcheck(s, ['prime']);
      const after = run.stdout.slice(UNREAD.length + 1).split('\n');
      assert.ok(run.stdout.startsWith(UNREAD + '\n'));
      assert.deepEqual(after.slice(0, 2), ['lawcheck: ERROR  25 errors', '']);
      assert.equal(after.filter((line) => /^\.lawcheck\/law\.yaml:\d+ {2}error\[law-invalid\]/.test(line)).length, 20);
      assert.equal(after.filter((line) => line.startsWith('  why:  ')).length, 1);
      const more = after.indexOf('... and 5 more errors (lawcheck check lists all)');
      assert.equal(more, 23);
      assert.equal(after[more + 1], '');
      assert.match(after[more + 2]!, /^next: /);
      assert.equal(run.code, 2);
    },
    {
      onMain: (s) => {
        const extra = Array.from({ length: 25 }, (_, i) => `  x${String(i + 1).padStart(2, '0')}:\n    why: x\n    statuss: y\n`).join('');
        write(s, '.lawcheck/law.yaml', read(s, '.lawcheck/law.yaml').replace('rules:\n', `rules:\n${extra}`));
      },
    },
  );
  await withSample(
    async (s) => {
      const run = await lawcheck(s, ['prime']);
      assert.equal(run.stdout, PRIME_S);
      assert.equal(run.code, 0);
    },
    { onMain: (s) => setRule(s, 'no-todo', "throw new Error('broken at load');\n") },
  );
});

function lawOf(types: number, rules: number): string {
  const ids = Array.from({ length: rules }, (_, i) => `rule-of-the-law-${i + 1}`);
  return [
    'lawcheck: 0.1.0',
    'required: ["src/**"]',
    'ignored: ["generated/**"]',
    'rules:',
    ...ids.map((id) => `  ${id}:\n    why: A reason of ${id}.`),
    'types:',
    ...Array.from({ length: types }, (_, i) => `  kind-${i + 1}:\n    about: What kind ${i + 1} holds.\n    paths: ["src/kind-${i + 1}/**"]\n    may_use: [kind-1]\n    rules: [${ids.join(', ')}]`),
    '',
  ].join('\n');
}

test('test 1747: prime says the same for 2 types and for 139 but for the counts, and names no id, path or list of the law', async () => {
  const texts: string[] = [];
  for (const [types, rules] of [[2, 1], [139, 18]] as const) {
    await inTemp(async (dir) => {
      const repo = newRepository(dir);
      for (let i = 1; i <= rules; i++) setRule(repo, `rule-of-the-law-${i}`, 'export function check() { return []; }\n');
      write(repo, '.lawcheck/law.yaml', lawOf(types, rules));
      const run = await lawcheck(repo, ['prime']);
      assert.equal(run.code, 0, run.stdout);
      assert.doesNotMatch(run.stdout, /kind-|rule-of-the-law|A reason of|src\/|generated/);
      texts.push(run.stdout);
    });
  }
  assert.equal(texts[1], texts[0]!.replace('The law here: 2 types, 1 rule.', 'The law here: 139 types, 18 rules.'));
});

test('test 2567: with only advisory reviewer rules prime asks for no paid review of its own, and says a missing review blocks nothing', async () => {
  await withR(async (r) => {
    write(r, '.lawcheck/law.yaml', read(r, '.lawcheck/law.yaml').replace('    context: ["docs/errors.md"]\n', '    context: ["docs/errors.md"]\n    status: advisory\n'));
    const text = (await lawcheck(r, ['prime'])).stdout;
    assert.ok(text.includes('\n- not-reviewed: every reviewer rule here is advisory, so a missing review is a warning and blocks nothing. Each file costs one call to the reviewer: ask the user first, then run lawcheck check --review\n'), text);
    assert.ok(!text.includes(REVIEW), text);
    write(r, '.lawcheck/config.yaml', 'base: main\n');
    const none = (await lawcheck(r, ['prime'])).stdout;
    assert.ok(none.includes('every reviewer rule here is advisory'), none);
    assert.ok(!none.includes('CI fail'), none);
  });
});
