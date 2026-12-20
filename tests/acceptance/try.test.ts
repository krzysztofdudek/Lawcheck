import { test } from 'node:test';
import { exampleText } from '../harness/examples.ts';
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { defaultAnswer, FAILED_MESSAGE, withFake } from './fake-reviewer.ts';
import { MiB, sparse, textHead } from '../limits/support.ts';
import { badConfig, badLaw, companionThrows, eachBeforeTheNext, linkOutside, noGit, noLaw, noRuleFile, overlap, PAIR, tooLargeToType, withBrokenRunner, withCompanion, withSlowRule, withUnsupportedPath } from './two-faults.ts';
import type { Fault } from './two-faults.ts';
import { plural } from '../../dist/core/text/numbers.js';
import { D, D_PATH, F, F_PATH, F_PRIME, git, lawcheck, LAW, PROMPT_F, REVIEWER_CONFIG, setRule, withR, withSample, write } from './helpers.ts';


const tryIn = (cwd: string, args: string[], env: NodeJS.ProcessEnv = {}) => lawcheck(cwd, ['try', ...args], env);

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
        findings: [{ line: 2, message: FAILED_MESSAGE, severity: 'error' }],
        waived: 1,
        answer,
        prompt_chars: 2127,
      });
      assert.deepEqual(document, {
        schema: 'lawcheck-try/0',
        rule: 'clear-errors',
        files: 1,
        summary: { findings: 2, files_with_findings: 1, waived: 2, calls_made: 2 },
        runs: [item(1), item(2)],
        next: null,
      });
      assert.equal(result.code, 1);
    });
  });
});

test('test 127: JSON of a script rule', async () => {
  await withSample(async (s) => {
    const result = await tryIn(s, ['no-console', '--json']);
    assert.deepEqual(JSON.parse(result.stdout), {
      schema: 'lawcheck-try/0',
      rule: 'no-console',
      files: 2,
      summary: { findings: 1, files_with_findings: 1, waived: 0, calls_made: 0 },
      runs: [
        { file: 'src/core/price.ts', attempt: 1, verdict: null, findings: [{ line: 2, message: 'writes to the terminal with console.log', severity: 'error' }], waived: 0, answer: null, prompt_chars: null },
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

const TOO_MANY = `export function check({ files }) {\n  return files[0].path === '${F_PATH}' ? Array.from({ length: 4097 }, () => ({ message: 'm'.repeat(4096) })) : [];\n}\n`;
const AGAIN = 'lawcheck try again';
const USAGE = 'next: run lawcheck try as its usage line says: lawcheck try --help';
const usage = (name: string, args: string[], message: string): Fault => ({ name, args, says: ['lawcheck: ERROR  1 error', `error[usage]  ${message}`, USAGE] });
const noTarget = usage('a target that is no file', ['nope.ts'], "the target 'nope.ts' selects no file: git ignores it or it does not exist");
// A fault that leaves a word out says so with a mark that no command line gets.
const NO_RULE = '<no rule>';
const NO_FILE = '<no file>';
const tryingScript = (args: string[]) => ['try', ...(args.includes(NO_RULE) || args.includes('nope') ? [] : ['no-console']), ...args.filter((arg) => arg !== NO_RULE)];
const tryingReviewer = (args: string[]) => ['try', 'clear-errors', ...(args.includes(NO_FILE) || args.some((arg) => arg.endsWith('.ts')) ? [] : [F_PATH]), ...args.filter((arg) => arg !== NO_FILE)];
const contextUnread: Fault = {
  name: 'a context file too large to read',
  plant: (r) => sparse(r, 'docs/errors.md', textHead('# Errors\n'), 16 * MiB + 1),
  says: ['lawcheck: ERROR  1 error', 'docs/errors.md  error[file-too-large]  the file holds 16,777,217 bytes, more than the 16 MiB a file read as text may hold', 'next: make docs/errors.md smaller than 16 MiB, or ask the user to leave it out of the types with a pattern that starts with ! in .lawcheck/law.yaml, then run lawcheck try again'],
};
const tooLarge: Fault = {
  name: 'a prompt past its limit',
  plant: (r) => write(r, '.lawcheck/config.yaml', `${REVIEWER_CONFIG}  max_chars: 100\n`),
  says: ['lawcheck: ERROR  1 error', `${F_PATH}  error[too-large-to-review]  the prompt for clear-errors holds 2046 characters; reviewer.max_chars is 100`, "next: try clear-errors on a smaller file; raising reviewer.max_chars is the user's decision"],
};
const tooMany: Fault = {
  name: 'a rule that returns too many findings',
  plant: (r) => setRule(r, 'no-console', TOO_MANY),
  says: [
    'lawcheck: ERROR  1 error',
    '.lawcheck/rules/no-console.mjs  error[too-many-findings]  returns 4,097 findings with 16,781,312 characters of message in this run; the rules of a run may return 200,000 findings with 16,777,216 characters of message in all, and they returned 4,097 with 16,781,312',
    'next: make the rules return fewer findings, or ask the user to narrow the types that list them, then run lawcheck try again',
  ],
};
const MOVE = 'next: move the repository, or Lawcheck itself, to a path with no * or backslash, then run lawcheck try again';
const noTimes = usage('--times 0', ['--times', '0'], 'the flag --times takes a number of at least 1');

test('test 1518: of two faults of neighbouring steps try of a script rule reports the earlier one, with its text', async () => {
  const unbound: Fault = {
    ...usage('a rule no type lists', [], 'no file has a type that lists no-console; name the files to try it on: lawcheck try no-console <path or pattern>'),
    law: (text) => text.replace('        rules: [no-console, clear-errors]\n', ''),
  };
  // The rule returns more than a run may hold for its first file and throws on its last.
  const throws: Fault = {
    name: 'a rule that throws',
    plant: (r) => setRule(r, 'no-console', TOO_MANY.replace('  return ', "  if (files[0].path === 'src/core/tax.ts') throw new Error('broken');\n  return ")),
    says: ['lawcheck: ERROR  1 error', '.lawcheck/rules/no-console.mjs  error[rule-crashed]  throws on src/core/tax.ts: broken', 'next: fix .lawcheck/rules/no-console.mjs, then run lawcheck try again'],
  };
  const unknown: Fault = usage('a rule the law does not have', ['nope'], "the law has no rule 'nope'");
  // The flags also go with no reviewer rule together, which the next step would say.
  const flags = usage('flags of reviewer rules', ['--dry-run', '--max-calls', '3'], '--times, --dry-run and --max-calls go only with a reviewer rule, and no-console is a script rule');
  const noRule = usage('no rule', [NO_RULE], 'try takes the id of a rule: lawcheck try <rule> [<path or pattern>...]');
  await eachBeforeTheNext([noRule, noTimes, noLaw(AGAIN), noGit(AGAIN), badLaw(AGAIN), unknown, badConfig(AGAIN), noRuleFile(AGAIN), contextUnread, flags, noTarget, tooLargeToType(AGAIN), overlap(AGAIN), unbound, linkOutside(AGAIN), throws, tooMany], tryingScript);
  await Promise.all([
    withUnsupportedPath(MOVE, (unsupported) => eachBeforeTheNext([unbound, unsupported, linkOutside(AGAIN)], tryingScript)),
    withBrokenRunner(AGAIN, (broken) => eachBeforeTheNext([linkOutside(AGAIN), broken], tryingScript)),
  ]);
});

test('test 1518: try reports a rule past the time of the rules after a link that leads outside, and before the too many findings it returned', async () => {
  const spins = TOO_MANY.replace('  return ', "  if (files[0].path === 'src/core/tax.ts') while (true) {}\n  return ");
  await withSlowRule(AGAIN, '.lawcheck/rules/no-console.mjs', spins, 'src/core/tax.ts', (slow) => eachBeforeTheNext([linkOutside(AGAIN), slow, tooMany], tryingScript));
});

test('test 1518: of two faults of neighbouring steps try of a reviewer rule reports the earlier one, with its text and the calls it made', async () => {
  const flags = usage('--max-calls with --dry-run', ['--dry-run', '--max-calls', '3'], '--max-calls does not go with --dry-run, which makes no call');
  const pattern = usage('a pattern', ['src/core/*.ts'], "a reviewer rule takes files one by one, and 'src/core/*.ts' is a pattern");
  const noCallsAllowed: Fault = {
    name: 'more calls than the run may send',
    args: ['--max-calls', '0'],
    says: ['lawcheck: ERROR  1 error', 'error[too-many-reviews]  this run needs 1 reviewer calls and may send 0', "next: 1 reviewer calls are needed and the limit is 0; raising reviewer.max_calls or --max-calls is the user's decision"],
  };
  const callFails: Fault = {
    name: 'a call that fails',
    answer: () => ({ status: 400, body: '{}' }),
    says: [
      'lawcheck: ERROR  1 error, 1 reviewer call',
      `${F_PATH}  error[reviewer-unreachable]  clear-errors: HTTP 400 Bad Request`,
      'next: fix what the reviewer at <fake> says, then run the same command again; try keeps no answer, so it makes every call again',
    ],
    calls: 1,
  };
  const noFile = usage('a reviewer rule with no file', [NO_FILE], 'a reviewer rule is tried on the files you name, one call each: lawcheck try clear-errors <file>...');
  await eachBeforeTheNext([noRuleFile(AGAIN), contextUnread, flags, pattern, noTarget, tooLargeToType(AGAIN), overlap(AGAIN), tooLarge, noCallsAllowed, callFails], tryingReviewer);
  await eachBeforeTheNext([flags, noFile, overlap(AGAIN)], tryingReviewer);
});

test('test 1518: try of a reviewer rule with a companion reports the fault of the earlier step, from the types to the size of the prompt', async () => {
  const spins = 'export function companion() {\n  while (true) {}\n}\n';
  await Promise.all([
    eachBeforeTheNext([tooLargeToType(AGAIN), overlap(AGAIN), linkOutside(AGAIN), companionThrows(AGAIN), tooLarge], tryingReviewer, withCompanion),
    withUnsupportedPath(MOVE, (unsupported) => eachBeforeTheNext([overlap(AGAIN), unsupported, linkOutside(AGAIN)], tryingReviewer, withCompanion)),
    withBrokenRunner(AGAIN, (broken) => eachBeforeTheNext([linkOutside(AGAIN), broken, tooLarge], tryingReviewer, withCompanion)),
    withSlowRule(AGAIN, PAIR, spins, F_PATH, (slow) => eachBeforeTheNext([linkOutside(AGAIN), slow, tooLarge], tryingReviewer, withCompanion)),
  ]);
});

test('test 1518: try tells a missing reviewer together with the calls past their limit, and a dry run ends before a prompt past its limit stops a try', async () => {
  const noReviewer: Fault = {
    name: 'no reviewer and more calls than the run may send',
    plant: (r) => rmSync(join(r, '.lawcheck/config.yaml')),
    args: ['--max-calls', '0'],
    says: [
      'lawcheck: ERROR  2 errors',
      'error[reviewer-not-configured]  no reviewer.provider is set in .lawcheck/config.yaml',
      'error[too-many-reviews]  this run needs 1 reviewer calls and may send 0',
      'next: ask the user to set reviewer.provider and reviewer.model in .lawcheck/config.yaml, then run lawcheck try again',
    ],
  };
  await eachBeforeTheNext([noReviewer], (args) => ['try', 'clear-errors', F_PATH, ...args]);
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F);
      write(r, '.lawcheck/config.yaml', `${REVIEWER_CONFIG}  max_chars: 100\n`);
      const dry = await tryIn(r, ['clear-errors', F_PATH, '--dry-run'], { LAWCHECK_REVIEWER_ENDPOINT: fake.url });
      assert.equal(dry.stdout, `lawcheck: try clear-errors (reviewer rule, enforced)  dry run: 0 reviewer calls, none made\n\n${F_PATH}  too large: a prompt of 2127 characters; reviewer.max_chars is 100\n`);
      assert.equal(dry.code, 0);
      assert.equal(fake.requests.length, 0);
    });
  });
});
