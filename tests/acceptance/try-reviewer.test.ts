import { test } from 'node:test';
import { exampleText } from '../harness/examples.ts';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { defaultAnswer, FAILED_MESSAGE, withFake } from './fake-reviewer.ts';
import { plural } from '../../dist/core/text/numbers.js';
import { F, F_PATH, F_PRIME, git, lawcheck, PROMPT_F, REVIEWER_CONFIG, withR, write } from './helpers.ts';
import { tryIn } from './try-bench.ts';

test('test 123: a reviewer rule is asked with check prompt, records nothing, and runs dry', async () => {
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F);
      const env = { LAWCHECK_REVIEWER_ENDPOINT: fake.url };
      const once = await tryIn(r, ['clear-errors', F_PATH], env);
      assert.equal(once.stdout, exampleText('try-reviewer'));
      assert.equal(once.code, 1);
      assert.equal(fake.requests.length, 1);
      assert.equal(fake.requests[0]!.json.messages[0].content, PROMPT_F);
      assert.equal(git(r, 'status', '--porcelain'), '?? src/core/refund.ts\n');
      assert.equal(existsSync(join(r, '.lawcheck/verdicts')), false);
      assert.equal(existsSync(join(r, '.lawcheck/.local')), false);
      const twice = await tryIn(r, ['clear-errors', F_PATH, '--times', '2'], env);
      assert.equal(twice.stdout, exampleText('try-times'));
      assert.equal(twice.code, 1);
      assert.equal(fake.requests.length, 3);
      const dry = await tryIn(r, ['clear-errors', F_PATH, '--dry-run', '--times', '3'], env);
      assert.equal(dry.stdout, exampleText('try-dry-run'));
      assert.equal(dry.code, 0);
      assert.equal(fake.requests.length, 3);
    });
  });
});

test('test 124: a pass that try paid for is not recorded', async () => {
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F_PRIME);
      const tried = await tryIn(r, ['clear-errors', F_PATH], { LAWCHECK_REVIEWER_ENDPOINT: fake.url });
      assert.equal(tried.stdout, 'lawcheck: try clear-errors (reviewer rule, enforced)  nothing found in 1 file, 1 waived, 1 reviewer call\n');
      assert.equal(tried.code, 0);
      const checked = await lawcheck(r, ['check', '--base', 'main']);
      assert.match(checked.stdout, /^src\/core\/refund\.ts {2}error\[not-reviewed\]/m);
      assert.equal(checked.code, 1);
      await lawcheck(r, ['check', '--review', '--base', 'main'], { LAWCHECK_REVIEWER_ENDPOINT: fake.url });
      assert.equal(fake.requests.length, 2);
      const again = await tryIn(r, ['clear-errors', F_PATH], { LAWCHECK_REVIEWER_ENDPOINT: fake.url });
      assert.equal(again.stdout, tried.stdout);
      assert.equal(fake.requests.length, 3);
    });
  });
});

test('test 125: what stops a reviewer rule before the first call', async () => {
  await withFake(async (fake) => {
    const env = { LAWCHECK_REVIEWER_ENDPOINT: fake.url };
    await withR(
      async (r) => {
        write(r, F_PATH, F);
        const result = await tryIn(r, ['clear-errors', F_PATH], env);
        assert.match(result.stdout, /^error\[reviewer-not-configured\]/m);
        assert.equal(result.code, 2);
      },
      { onMain: (r) => git(r, 'rm', '-q', '.lawcheck/config.yaml') },
    );
    await withR(async (r) => {
      write(r, F_PATH, F);
      const many = await tryIn(r, ['clear-errors', F_PATH, '--times', '3', '--max-calls', '2'], env);
      assert.match(many.stdout, /^error\[too-many-reviews\] .*3.*2/m);
      assert.equal(many.code, 2);
      const unset = await tryIn(r, ['clear-errors', F_PATH]);
      assert.match(unset.stdout, /^error\[reviewer-unreachable\]/m);
      assert.equal(unset.code, 2);
    });
    await withR(
      async (r) => {
        write(r, F_PATH, F);
        const large = await tryIn(r, ['clear-errors', F_PATH], env);
        assert.match(large.stdout, /^src\/core\/refund\.ts {2}error\[too-large-to-review\]/m);
        assert.equal(large.code, 2);
      },
      { onMain: (r) => write(r, '.lawcheck/config.yaml', REVIEWER_CONFIG + '  max_chars: 2126\n') },
    );
    await withR(
      async (r) => {
        write(r, F_PATH, F);
        const both = await tryIn(r, ['clear-errors', F_PATH], env);
        assert.match(both.stdout, /^src\/core\/refund\.ts {2}error\[too-large-to-review\]/m);
        assert.doesNotMatch(both.stdout, /reviewer-not-configured/);
        assert.equal(both.code, 2);
      },
      { onMain: (r) => write(r, '.lawcheck/config.yaml', 'reviewer:\n  max_chars: 100\n') },
    );
    assert.equal(fake.requests.length, 0);
  });
  await withFake(
    async (fake) => {
      await withR(async (r) => {
        write(r, F_PATH, F);
        const result = await tryIn(r, ['clear-errors', F_PATH], { LAWCHECK_REVIEWER_ENDPOINT: fake.url });
        assert.match(result.stdout, /^src\/core\/refund\.ts {2}error\[reviewer-unreachable\] .*500/m);
        assert.ok(result.stdout.endsWith(`\nnext: wait until the reviewer at ${fake.url} works again, then run the same command again; try keeps no answer, so it makes every call again\n`), result.stdout);
        assert.equal(result.code, 2);
      });
    },
    () => ({ status: 500, body: '{}' }),
  );
});

test('S3-9: a try that ends with exit 2 after reviewer calls says how many it made, in the text and in the JSON', async () => {
  await withFake(
    async (fake) => {
      await withR(async (r) => {
        write(r, F_PATH, F);
        const text = await tryIn(r, ['clear-errors', F_PATH], { LAWCHECK_REVIEWER_ENDPOINT: fake.url });
        assert.equal(text.code, 2);
        assert.ok(fake.requests.length >= 1);
        assert.equal(text.stdout.split('\n')[0], `lawcheck: ERROR  1 error, ${plural(fake.requests.length, 'reviewer call')}`);
        const before = fake.requests.length;
        const json = await tryIn(r, ['clear-errors', F_PATH, '--json'], { LAWCHECK_REVIEWER_ENDPOINT: fake.url });
        assert.equal(JSON.parse(json.stdout).calls_made, fake.requests.length - before);
      });
    },
    () => ({ status: 500, body: '{}' }),
  );
});

test('test 126: JSON of a reviewer rule asked twice', async () => {
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F);
      const result = await tryIn(r, ['clear-errors', F_PATH, '--times', '2', '--json'], { LAWCHECK_REVIEWER_ENDPOINT: fake.url });
      const document = JSON.parse(result.stdout);
      const answer = defaultAnswer(PROMPT_F);
      const item = (attempt: number) => ({
        file: F_PATH,
        attempt,
        verdict: 'fail',
        findings: [{ line: 2, message: FAILED_MESSAGE, amount: null, severity: 'error', scope: 'file' }],
        waived: 1,
        answer,
        prompt_chars: 2127,
      });
      assert.deepEqual(document, {
        schema: 'lawcheck-try/0',
        rule: 'clear-errors',
        rule_file: null,
        law: null,
        files: 1,
        summary: { findings: 2, files_with_findings: 1, waived: 2, calls_made: 2 },
        types: null,
        runs: [item(1), item(2)],
        next: null,
      });
      assert.equal(result.code, 1);
    });
  });
});
