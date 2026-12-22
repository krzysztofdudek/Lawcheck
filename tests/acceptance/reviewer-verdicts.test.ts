import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAILED_MESSAGE, withFake } from './fake-reviewer.ts';
import { F_PATH, F_PRIME, findingLines, git, KEY_F_PRIME, KEY_PRICE, KEY_TAX, lawcheck, read, REVIEWER_CONFIG, REVIEWER_LAW, run, withR, write } from './helpers.ts';
import { notReviewedOf, replaceOnce, reviewOfF } from './reviewer-law-shared.ts';

test('test 70: what re-opens a verdict', async () => {
  const withVerdicts = { onMain: (r: string) => write(r, '.lawcheck/verdicts', `${KEY_PRICE} clear-errors\n${KEY_TAX} clear-errors\n`) };
  const notReviewed = (stdout: string) => findingLines(stdout).filter((line) => line.includes('[not-reviewed]'));
  const cases: [string, (r: string) => void, string[], number][] = [
    ['nothing', () => undefined, [], 0],
    [
      'the why',
      (r) => write(r, '.lawcheck/law.yaml', REVIEWER_LAW.replace('what happened and what to do next.', 'what happened and what to do.')),
      ['src/core/price.ts  warning[not-reviewed]  clear-errors has no verdict for this content', 'src/core/tax.ts  warning[not-reviewed]  clear-errors has no verdict for this content'],
      0,
    ],
    ['the status', (r) => write(r, '.lawcheck/law.yaml', replaceOnce(REVIEWER_LAW, '    context:', '    status: advisory\n    context:')), [], 0],
    ['the model', (r) => write(r, '.lawcheck/config.yaml', REVIEWER_CONFIG.replace('test-model', 'other-model')), [], 0],
    [
      'a context file',
      (r) => write(r, 'docs/errors.md', read(r, 'docs/errors.md').replace('Say what', 'Always say what')),
      ['src/core/price.ts  warning[not-reviewed]  clear-errors has no verdict for this content', 'src/core/tax.ts  warning[not-reviewed]  clear-errors has no verdict for this content'],
      0,
    ],
    ['a move', (r) => git(r, 'mv', 'src/core/price.ts', 'src/core/cost.ts'), ['src/core/cost.ts  error[not-reviewed]  clear-errors has no verdict for this content'], 1],
  ];
  await Promise.all(
    cases.map(([name, change, expected, code]) =>
      withR(async (r) => {
        change(r);
        const result = await run(r, null, ['--full', '--base', 'main']);
        assert.deepEqual(notReviewed(result.stdout), expected, `${name}: ${result.stdout}`);
        assert.equal(result.code, code, `${name}: ${result.stdout}`);
      }, withVerdicts),
    ),
  );
});

const NO_WAIVERS = replaceOnce(REVIEWER_LAW, '        rules: [no-console, clear-errors]\n', '        rules: [no-console, clear-errors]\n        waivers: false\n');

const NOT_REVIEWED_F = 'src/core/refund.ts  error[not-reviewed]  clear-errors has no verdict for this content';

const NOT_REVIEWED_NAMED = NOT_REVIEWED_F.replace('error[', 'warning[');

test('R-97: a pass recorded while the waiver counted is no pass once the type sets waivers: false, in check, check of a named file, explain and --review', async () => {
  await withFake(async (fake) => {
    await withR(
      async (r) => {
        write(r, F_PATH, F_PRIME);
        const recorded = await run(r, fake, ['--review', '--base', 'main']);
        assert.equal(recorded.code, 0, recorded.stdout);
        assert.equal(read(r, '.lawcheck/verdicts'), `${KEY_PRICE} clear-errors\n${KEY_TAX} clear-errors\n${KEY_F_PRIME} clear-errors\n`);
        git(r, 'add', '-A');
        git(r, 'commit', '-q', '-m', 'reviewed');
        write(r, '.lawcheck/law.yaml', NO_WAIVERS);
        git(r, 'commit', '-q', '-am', 'no waivers');

        const plain = await run(r, null, []);
        assert.deepEqual(notReviewedOf(plain.stdout), [NOT_REVIEWED_F], plain.stdout);
        assert.equal(plain.code, 1, plain.stdout);
        const named = await run(r, null, [F_PATH]);
        assert.equal(named.stdout.split('\n')[0], 'lawcheck: PASS  1 warning in 1 named file', named.stdout);
        assert.deepEqual(findingLines(named.stdout), [NOT_REVIEWED_NAMED], named.stdout);
        assert.equal(named.code, 0, named.stdout);
        const full = await run(r, null, ['--full', '--base', 'main']);
        assert.deepEqual(notReviewedOf(full.stdout), [NOT_REVIEWED_F], full.stdout);
        assert.equal(full.code, 1, full.stdout);
        const json = await run(r, null, ['--full', '--base', 'main', '--json']);
        assert.deepEqual(JSON.parse(json.stdout).reviews, { missing: 1, calls_made: 0, passes_recorded: 0 });
        assert.equal(json.code, 1, json.stdout);
        const file = await lawcheck(r, ['explain', F_PATH]);
        assert.match(reviewOfF(file.stdout), /^ {4}clear-errors {2}reviewer {2}enforced {2}from library {2}not reviewed {2}/, file.stdout);
        assert.equal(file.code, 0, file.stdout);
        const rule = await lawcheck(r, ['explain', '--rule', 'clear-errors']);
        assert.ok(rule.stdout.split('\n').includes('  binds:  3 files; 2 have a verdict for their content'), rule.stdout);
        assert.equal(rule.code, 0, rule.stdout);
        assert.equal(fake.requests.length, 1);

        const again = await run(r, fake, ['--review', '--base', 'main']);
        assert.equal(fake.requests.length, 2);
        assert.ok(fake.requests[1]!.prompt.endsWith('\n\n<waived>\nnone\n</waived>'), fake.requests[1]!.prompt);
        assert.deepEqual(findingLines(again.stdout), [`src/core/refund.ts:4  error[clear-errors]  ${FAILED_MESSAGE}`], again.stdout);
        assert.equal(again.code, 1, again.stdout);
      },
      { onMain: (r) => write(r, '.lawcheck/verdicts', `${KEY_PRICE} clear-errors\n${KEY_TAX} clear-errors\n`) },
    );
  });
});

test('R-97: the verdict line of F\' from section 5, written while its waiver counted, passes it under a type that reads waivers and not under one with waivers: false', async () => {
  type Seen = [string[], string, string[], number];
  const cases: [string, string, Seen[], string][] = [
    [
      'waivers counted',
      REVIEWER_LAW,
      [
        [['--base', 'main'], 'lawcheck: PASS  1 changed file (against main), 1 waiver', [], 0],
        [[F_PATH], 'lawcheck: PASS  1 named file, 1 waiver', [], 0],
      ],
      'reviewed',
    ],
    [
      'waivers: false',
      NO_WAIVERS,
      [
        [['--base', 'main'], 'lawcheck: FAIL  1 error in 1 changed file (against main)', [NOT_REVIEWED_F], 1],
        [[F_PATH], 'lawcheck: PASS  1 warning in 1 named file', [NOT_REVIEWED_NAMED], 0],
      ],
      'not reviewed',
    ],
  ];
  await Promise.all(
    cases.map(([name, law, seen, state]) =>
      withR(
        async (r) => {
          write(r, F_PATH, F_PRIME);
          for (const [args, first, notReviewed, code] of seen) {
            const result = await run(r, null, args);
            assert.equal(result.stdout.split('\n')[0], first, `${name}: ${result.stdout}`);
            assert.deepEqual(notReviewedOf(result.stdout), notReviewed, `${name}: ${result.stdout}`);
            assert.equal(result.code, code, `${name}: ${result.stdout}`);
          }
          const file = await lawcheck(r, ['explain', F_PATH]);
          assert.match(reviewOfF(file.stdout), new RegExp(`^ {4}clear-errors {2}reviewer {2}enforced {2}from library {2}${state} {2}`), `${name}: ${file.stdout}`);
          assert.equal(file.code, 0, `${name}: ${file.stdout}`);
        },
        {
          onMain: (r) => {
            write(r, '.lawcheck/law.yaml', law);
            write(r, '.lawcheck/verdicts', `${KEY_F_PRIME} clear-errors\n`);
          },
        },
      ),
    ),
  );
});

test('test 71: two branches merge their verdicts', async () => {
  await withFake(async (fake) => {
    await withR(
      async (r) => {
        git(r, 'checkout', '-q', '-b', 'a', 'main');
        const onA = await run(r, fake, ['--full', '--review', '--base', 'main']);
        assert.equal(fake.requests.length, 1, onA.stdout);
        assert.ok(fake.requests[0]!.prompt.includes('\n<file path="src/core/tax.ts">\n'));
        assert.equal(read(r, '.lawcheck/verdicts'), `${KEY_PRICE} clear-errors\n${KEY_TAX} clear-errors\n`);
        git(r, 'add', '-A');
        git(r, 'commit', '-q', '-m', 'a');
        git(r, 'checkout', '-q', '-b', 'b', 'main');
        write(r, F_PATH, F_PRIME);
        const onB = await run(r, fake, ['--review', '--base', 'main']);
        assert.equal(onB.code, 0, onB.stdout);
        assert.equal(fake.requests.length, 2);
        git(r, 'add', '-A');
        git(r, 'commit', '-q', '-m', 'b');
        git(r, 'merge', '-q', '--no-edit', 'a');
        assert.equal(git(r, 'status', '--porcelain'), '');
        const merged = await run(r, fake, ['--full', '--base', 'main']);
        assert.ok(!merged.stdout.includes('not-reviewed'), merged.stdout);
        assert.equal(fake.requests.length, 2);
      },
      {
        onMain: (r) => {
          write(r, '.lawcheck/.gitattributes', 'verdicts merge=union\n');
          write(r, '.lawcheck/verdicts', `${KEY_PRICE} clear-errors\r\ngarbage\r\n<<<<<<< HEAD\r\n`);
        },
      },
    );
  });
});
