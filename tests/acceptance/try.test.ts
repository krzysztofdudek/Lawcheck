import { test } from 'node:test';
import { exampleText } from '../harness/examples.ts';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { withFake } from './fake-reviewer.ts';
import { D, D_PATH, F, F_PATH, git, lawcheck, LAW, setRule, withR, withSample, write } from './helpers.ts';
import { tryIn } from './try-bench.ts';

test('test 116: a script rule on the files it binds, on a file, and on a file it does not bind', async () => {
  await withSample(async (s) => {
    const bound = await tryIn(s, ['no-console']);
    assert.equal(bound.stdout, exampleText('try-script'));
    assert.equal(bound.code, 1);
    const main = await tryIn(s, ['no-console', 'src/cli/main.ts']);
    assert.equal(
      main.stdout,
      [
        'lawcheck: try no-console (script rule, enforced)  1 finding in 1 of 1 file',
        '',
        'src/cli/main.ts:2  error[no-console]  writes to the terminal with console.log',
        '  why:  Only the command layer writes to the terminal.',
        '',
      ].join('\n'),
    );
    assert.equal(main.code, 1);
    const readme = await tryIn(s, ['no-todo', 'README.md']);
    assert.equal(readme.stdout, 'lawcheck: try no-todo (script rule, advisory)  nothing found in 1 file\n');
    assert.equal(readme.code, 0);
  });
});

test('test 117: directories, patterns and their union', async () => {
  await withSample(async (s) => {
    const three = 'lawcheck: try no-console (script rule, enforced)  2 findings in 2 of 3 files';
    for (const [cwd, args] of [
      [s, ['no-console', 'src']],
      [s, ['no-console', 'src/**/*.ts']],
      [join(s, 'src'), ['no-console', 'c*/*.ts']],
    ] as const) {
      const result = await tryIn(cwd, [...args]);
      const lines = result.stdout.split('\n');
      assert.equal(lines[0], three, args.join(' '));
      assert.ok(lines.some((line) => line.startsWith('src/cli/main.ts:2  error[no-console]')));
      assert.ok(lines.some((line) => line.startsWith('src/core/price.ts:2  error[no-console]')));
      assert.equal(result.code, 1);
    }
    const union = await tryIn(s, ['no-console', 'src/core/price.ts', 'src/core']);
    assert.equal(union.stdout.split('\n')[0], 'lawcheck: try no-console (script rule, enforced)  1 finding in 1 of 2 files');
    assert.equal(union.code, 1);
    write(s, 'src/core/blob.ts', Buffer.from([0x78, 0x00]));
    const binary = await tryIn(s, ['no-console', 'src/core/*']);
    assert.equal(binary.stdout.split('\n')[0], 'lawcheck: try no-console (script rule, enforced)  1 finding in 1 of 2 files');
    assert.equal(binary.code, 1);
  });
});

test('commands-slice §5: a target that names a file git lists is that file, before it is a pattern', async () => {
  await withSample(async (s) => {
    write(s, 'src/core/{w}.ts', "console.log('w');\n");
    const script = await tryIn(s, ['no-console', 'src/core/{w}.ts']);
    assert.equal(script.stdout.split('\n')[0], 'lawcheck: try no-console (script rule, enforced)  1 finding in 1 of 1 file');
    assert.equal(script.code, 1);
  });
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, 'src/core/{w}.ts', F);
      const reviewed = await tryIn(r, ['clear-errors', 'src/core/{w}.ts'], { LAWCHECK_REVIEWER_ENDPOINT: fake.url });
      assert.equal(reviewed.stdout.split('\n')[0], 'lawcheck: try clear-errors (reviewer rule, enforced)  1 finding in 1 of 1 file, 1 waived, 1 reviewer call');
      assert.equal(reviewed.code, 1);
      assert.equal(fake.requests.length, 1);
    });
  });
});

test('test 118: a reviewer rule takes files alone', async () => {
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F);
      for (const args of [['clear-errors'], ['clear-errors', 'src/core'], ['clear-errors', 'src/core/*.ts'], ['clear-errors', F_PATH, '--dry-run', '--max-calls', '3']]) {
        const result = await tryIn(r, args, { LAWCHECK_REVIEWER_ENDPOINT: fake.url });
        assert.match(result.stdout, /^error\[usage\]/m, args.join(' '));
        assert.equal(result.code, 2);
      }
      assert.equal(fake.requests.length, 0);
    });
  });
});

test('test 119: waivers count, and nothing is written', async () => {
  await withSample(async (s) => {
    write(s, D_PATH, D);
    const result = await tryIn(s, ['no-console', D_PATH]);
    const lines = result.stdout.split('\n');
    assert.equal(lines[0], 'lawcheck: try no-console (script rule, enforced)  1 finding in 1 of 1 file, 1 waived');
    assert.deepEqual(
      lines.filter((line) => /error\[/.test(line)),
      ['src/core/discount.ts:2  error[no-console]  writes to the terminal with console.log'],
    );
    assert.equal(result.code, 1);
    assert.equal(git(s, 'status', '--porcelain'), '?? src/core/discount.ts\n');
    assert.equal(existsSync(join(s, '.lawcheck/.local')), false);
  });
});

test('test 120: a file with no type reaches a rule with type null', async () => {
  await withSample(
    async (s) => {
      const readme = await tryIn(s, ['spare', 'README.md']);
      assert.equal(readme.stdout.split('\n')[2], 'README.md  error[spare]  null');
      assert.equal(readme.code, 1);
      const price = await tryIn(s, ['spare', 'src/core/price.ts']);
      assert.equal(price.stdout.split('\n')[2], 'src/core/price.ts  error[spare]  library');
      assert.equal(price.code, 1);
      const none = await tryIn(s, ['spare']);
      assert.match(none.stdout, /^error\[usage\]/m);
      assert.equal(none.code, 2);
    },
    {
      onMain: (s) => {
        write(s, '.lawcheck/law.yaml', LAW.replace('rules:\n', 'rules:\n  spare:\n    why: Nothing lists it.\n'));
        setRule(s, 'spare', 'export function check({ files }) { return [{ message: String(files[0].type) }]; }\n');
      },
    },
  );
});

test('test 121: a rule that throws is rule-crashed', async () => {
  await withSample(
    async (s) => {
      const result = await tryIn(s, ['no-console']);
      assert.match(result.stdout, /^\.lawcheck\/rules\/no-console\.mjs {2}error\[rule-crashed\]/m);
      assert.equal(result.code, 2);
    },
    { onMain: (s) => setRule(s, 'no-console', "export function check() { throw new Error('broken'); }\n") },
  );
});

test('test 122: usage', async () => {
  await withSample(async (s) => {
    const cases = [
      [],
      ['nope'],
      ['no-consol'],
      ['forbidden-use', 'src'],
      ['no-console', '--times', '2'],
      ['no-console', '--dry-run'],
      ['no-console', '--max-calls', '3'],
      ['--all'],
      ['no-console', 'nope.ts'],
      ['no-console', 'src/**/*.zzz'],
      ['no-console', 'src/{a'],
      ['no-console', '../x'],
    ];
    for (const args of cases) {
      const result = await tryIn(s, args);
      assert.match(result.stdout, /^error\[usage\]/m, args.join(' '));
      assert.equal(result.code, 2, args.join(' '));
      if (args[0] === 'no-consol') assert.match(result.stdout, /'no-console'/);
      if (args[1] === 'nope.ts') assert.match(result.stdout, /git ignores it or it does not exist/);
      if (args[1] === 'src/**/*.zzz') assert.match(result.stdout, /matches no file/);
    }
    write(s, '.gitignore', 'src/core/gen.ts\n');
    write(s, 'src/core/gen.ts', 'console.log(1);\n');
    write(s, 'src/core/blob.ts', Buffer.from([0x78, 0x00]));
    for (const [args, why] of [[['no-console', 'src/core/gen.ts'], /git ignores it or it does not exist/], [['no-console', 'src/core/blob.ts'], /it is binary/]] as const) {
      const result = await tryIn(s, [...args]);
      assert.match(result.stdout, /^error\[usage\]/m, args.join(' '));
      assert.match(result.stdout, why, args.join(' '));
      assert.equal(result.code, 2, args.join(' '));
    }
  });
});

test('test 127: JSON of a script rule', async () => {
  await withSample(async (s) => {
    const result = await tryIn(s, ['no-console', '--json']);
    assert.deepEqual(JSON.parse(result.stdout), {
      schema: 'lawcheck-try/0',
      rule: 'no-console',
      law: null,
      rule_file: null,
      types: null,
      files: 2,
      summary: { findings: 1, files_with_findings: 1, waived: 0, calls_made: 0 },
      runs: [
        { file: 'src/core/price.ts', attempt: 1, verdict: null, findings: [{ line: 2, message: 'writes to the terminal with console.log', amount: null, severity: 'error', scope: 'file' }], waived: 0, answer: null, prompt_chars: null },
        { file: 'src/core/tax.ts', attempt: 1, verdict: null, findings: [], waived: 0, answer: null, prompt_chars: null },
      ],
      next: null,
    });
    assert.equal(result.code, 1);
  });
});

test('S5-10: a reviewer that answers a line as a string is told its line is no whole number, and the numbers outside the file keep their words', async () => {
  const answer = (line: unknown) => `{"verdict":"fail","findings":[{"line":${JSON.stringify(line)},"message":"x"}]}`;
  for (const [line, said] of [
    ['2', `a finding's line is "2", not a whole number`],
    [1.5, "a finding's line is 1.5, not a whole number"],
    [99, 'a finding is at line 99, outside lines 1 to'],
  ] as [unknown, string][]) {
    await withFake(
      async (fake) => {
        await withR(async (r) => {
          write(r, F_PATH, F);
          const tried = await tryIn(r, ['clear-errors', F_PATH], { LAWCHECK_REVIEWER_ENDPOINT: fake.url });
          assert.equal(tried.code, 2, tried.stdout);
          const found = tried.stdout.split('\n').find((l) => l.startsWith('src/core/refund.ts  error[reviewer-bad-answer]  '));
          assert.ok(found?.includes(said), `${JSON.stringify(line)}: ${tried.stdout}`);
        });
      },
      () => ({ body: JSON.stringify({ choices: [{ message: { role: 'assistant', content: answer(line) } }] }) }),
    );
  }
});

test('S5-10: a target that matches no file says so once, and a rule that asks for more calls than the limit never calls an unreachable reviewer', async () => {
  await withSample(async (s) => {
    const none = await tryIn(s, ['no-console', 'src/**/*.zzz']);
    assert.equal(none.stdout.split('\n')[2], "error[usage]  the target 'src/**/*.zzz' matches no file");
    const folder = await tryIn(s, ['no-console', 'tools/empty']);
    assert.match(folder.stdout.split('\n')[2]!, /^error\[usage\]  the target 'tools\/empty' selects no file: git ignores it or it does not exist$/);
  });
  await withR(async (r) => {
    const env = { LAWCHECK_REVIEWER_ENDPOINT: 'http://127.0.0.1:1/v1' };
    const capped = await lawcheck(r, ['check', '--full', '--review', '--max-calls', '1'], env);
    assert.equal(capped.code, 2, capped.stdout);
    assert.deepEqual(capped.stdout.split('\n').filter((line) => line.includes('error[')), ['error[too-many-reviews]  this run needs 2 reviewer calls and may send 1']);
    assert.equal(capped.stderr, '');
    const one = await tryIn(r, ['clear-errors', 'src/core/tax.ts'], env);
    assert.ok(one.stderr.startsWith('lawcheck: 1 reviewer call to '), one.stderr);
  });
});
