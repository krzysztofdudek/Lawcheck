import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLaw } from '../../dist/core/law/parse-law.js';
import { NO_LAW, NO_REVIEWER, primer, primeText, unreadLawText } from '../../dist/output/prime.js';

const said = (reviewers: boolean, mayUse: boolean, folders = false, noReviewer = false) => primer({ reviewers, mayUse, folders, noReviewer });

const law = parseLaw(`lawcheck: 0.1.0
rules:
  r1:
    why: One.
  r2:
    why: Two.
types:
  root:
    paths: ["src/**"]
    rules: [r1]
    types:
      sub:
        paths: ["src/sub/**"]
  other:
    paths: ["lib/**"]
`).law!;

function kinds(scripts: string[]) {
  return { errors: [], unreadable: [], scripts: new Set(scripts), reviewers: new Map() };
}

test('commands-slice §4: a line that depends on the law stands only with its cause', () => {
  const lines = (text: string) => new Set(text.split('\n'));
  const added = (text: string) => [...lines(text)].filter((line) => !lines(said(false, false)).has(line));
  assert.deepEqual(added(said(true, false)), [
    '- not-reviewed: fix every other finding first, then run lawcheck check --review',
    '- lawcheck check --review --again, or --max-calls above reviewer.max_calls',
    '- try a reviewer rule on one file: lawcheck try <rule> <file>, with --dry-run first, since each file pays one call',
  ]);
  assert.deepEqual(added(said(false, true)), ['- widening may_use', '- adding a pattern to ignored, or taking one from required']);
  assert.deepEqual(added(said(false, false, true)), ['- adding a pattern to ignored, or taking one from required']);
  assert.ok(said(false, false).endsWith('\n\nMore: lawcheck docs\n'));
  assert.ok(NO_LAW.endsWith('\n'));
});

test('test 1750: the counts, the start command and the line on a law git ignores stand in the opening, and a law that cannot be read is not counted', () => {
  const first = primeText({ law, kinds: kinds(['r1', 'r2']), start: ' Start it here as: x', ignoredByGit: true }).split('\n');
  assert.ok(first[0]!.endsWith('in .lawcheck/rules/. The law here: 3 types, 2 rules. Start it here as: x'), first[0]);
  assert.ok(first[1]!.startsWith('Git ignores .lawcheck/law.yaml'), first[1]);
  assert.equal(first[2], '');
  assert.ok(!said(false, false).includes('The law here'));
  const unread = unreadLawText(' Start it here as: x', 'the errors');
  assert.ok(unread.split('\n')[0]!.endsWith('in .lawcheck/rules/. Start it here as: x'), unread);
  assert.ok(unread.endsWith('\n\nthe errors'), unread);
});

test('R-150: a law with may_use leaves adding a pattern to ignored to the user, as a law with required or ignored does, since a pattern of ignored takes a file out of the may_use list in force', () => {
  const mayUse = said(false, true);
  assert.ok(mayUse.includes('\n- widening may_use\n- adding a pattern to ignored, or taking one from required\n'), mayUse);
  assert.ok(!said(false, false).includes('ignored'));
  const both = said(false, true, true);
  assert.equal(both.split('adding a pattern to ignored').length, 2);
  assert.ok(both.includes('\n- adding a pattern to ignored, or taking one from required\n'));
  assert.ok(said(false, false, true).includes('\n- adding a pattern to ignored, or taking one from required\n'));
});

test('S6-5: with no reviewer set, the line on not-reviewed says so and leaves the setting to the user', () => {
  const unset = said(true, false, false, true);
  assert.ok(unset.includes(`\n${NO_REVIEWER}\n`));
  assert.equal(NO_REVIEWER, "- not-reviewed: no reviewer is set in .lawcheck/config.yaml, so a plain lawcheck check and CI fail on every file a reviewer rule judges; tell the user once, since setting a reviewer is the user's decision.");
  assert.ok(!unset.includes('then run lawcheck check --review'));
  assert.equal(said(false, false, false, true), said(false, false));
  assert.ok(primeText({ law, kinds: kinds([]), noReviewer: true }).includes(NO_REVIEWER));
  assert.ok(!primeText({ law, kinds: kinds(['r1', 'r2']), noReviewer: true }).includes('not-reviewed'));
});
