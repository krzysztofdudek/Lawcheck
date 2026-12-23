import { test } from 'node:test';
import { LIMITS_VARIABLE } from '../harness/tool.ts';
import { TEST_RULE_MS } from '../numbers.ts';
import { LIMITS } from '../../dist/adapters/rule-host/rule-run.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { anthropic, defaultAnswer, openai, startFake, withFake, type Fake, type Recorded, type Responder } from './fake-reviewer.ts';
import { F, F_PATH, findingLines, PROMPT_F, read, REVIEWER_CONFIG, REVIEWER_LAW, run, SECOND, startLawcheck, withR, write } from './helpers.ts';
import { CLAUDE_CONFIG, UNREACHABLE, claudeEnv, config, errorLine } from './reviewer-bench.ts';

type Ran = Awaited<ReturnType<typeof run>>;

async function reviewF(respond: Responder, check: (result: Ran, fake: Fake) => void, args = ['--review', '--base', 'main'], realClock = false): Promise<void> {
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F);
      check(await run(r, fake, args, { expect: { realClock } }), fake);
    });
  }, respond);
}

test('test 57: what the HTTP reviewer answers', async () => {
  await reviewF(() => ({ status: 500, body: 'oops' }), (result, fake) => {
    assert.equal(result.code, 2);
    assert.ok(errorLine(result.stdout, UNREACHABLE)?.includes('500'), result.stdout);
    assert.equal(fake.requests.length, 1);
  });
  await reviewF((request) => (request.index === 0 ? { status: 429, body: '{}' } : openai(defaultAnswer(request.prompt))), (result, fake) => {
    assert.equal(result.stdout, SECOND.replace('1 reviewer call', '2 reviewer calls'));
    assert.equal(result.code, 1);
    assert.equal(fake.requests.length, 2);
    assert.ok(fake.requests[1]!.start - fake.requests[0]!.start >= 2000, `${fake.requests[1]!.start - fake.requests[0]!.start} ms`);
  }, ['--review', '--base', 'main'], true);
  await reviewF(() => ({ status: 401, body: '{"error":{"message":"bad key"}}' }), (result, fake) => {
    assert.equal(result.code, 2);
    const line = errorLine(result.stdout, UNREACHABLE);
    assert.ok(line?.includes('401') && line.includes('bad key'), result.stdout);
    assert.ok(result.stdout.includes('\nnext: check the key in LAWCHECK_REVIEWER_KEY, then run the same command again'), result.stdout);
    assert.equal(fake.requests.length, 1);
  });
  await reviewF(() => ({ status: 200, headers: { 'content-type': 'text/html' }, body: '<html><body>Sign in</body></html>' }), (result, fake) => {
    assert.equal(result.code, 2);
    assert.ok(errorLine(result.stdout, UNREACHABLE), result.stdout);
    assert.equal(fake.requests.length, 1);
  });
  await reviewF(() => ({ close: true }), (result, fake) => {
    assert.equal(result.code, 2);
    assert.ok(errorLine(result.stdout, UNREACHABLE), result.stdout);
    assert.equal(fake.requests.length, 2);
  });
});

test('test 58: a request that passes reviewer.timeout is not sent again', async () => {
  await withFake(
    async (fake) => {
      await withR(
        async (r) => {
          write(r, F_PATH, F);
          const result = await run(r, fake, ['--review', '--base', 'main']);
          assert.equal(result.code, 2);
          assert.ok(errorLine(result.stdout, UNREACHABLE), result.stdout);
          assert.ok(result.ms < 10_000, `${result.ms} ms`);
          assert.equal(fake.requests.length, 1);
        },
        config(REVIEWER_CONFIG + '  timeout: 1\n'),
      );
    },
    () => ({ hang: true }),
  );
});

test('test 59: the first error starts no new review, and what was answered is kept', async () => {
  await withFake(
    async (fake) => {
      await withR(
        async (r) => {
          write(r, F_PATH, F);
          const result = await run(r, fake, ['--full', '--review', '--base', 'main']);
          assert.equal(result.code, 2);
          const errors = result.stdout.split('\n').filter((line) => line.includes('error[reviewer-unreachable]'));
          assert.equal(errors.length, 1, result.stdout);
          assert.ok(errors[0]!.startsWith(UNREACHABLE));
          assert.deepEqual(
            fake.requests.map((request) => request.prompt.match(/\n<file path="([^"]+)">/)![1]),
            ['src/core/price.ts', 'src/core/refund.ts'],
          );
          assert.equal(read(r, '.lawcheck/verdicts'), '04359891722bcd49bac46a26fbb25f2a clear-errors\n');
        },
        config(REVIEWER_CONFIG + '  parallel: 1\n'),
      );
    },
    (request) => (request.index === 0 ? openai('{"verdict":"pass","findings":[]}') : { status: 500, body: '' }),
  );
  await withFake(async (fake) => {
    await withR(
      async (r) => {
        write(r, F_PATH, F);
        const result = await run(r, fake, ['--review', '--base', 'main']);
        assert.equal(result.code, 1, result.stdout);
        assert.deepEqual(
          fake.requests.map((request) => request.prompt.match(/\n<why>\n([^\n]+)\n/)![1]),
          ['A rule that sorts before clear-errors.', 'An error a caller sees says what happened and what to do next.'],
        );
      },
      {
        onMain: (r) => {
          write(r, '.lawcheck/config.yaml', REVIEWER_CONFIG + '  parallel: 1\n');
          write(r, '.lawcheck/law.yaml', REVIEWER_LAW.replace('\ntypes:\n', '  a-rule:\n    why: A rule that sorts before clear-errors.\n\ntypes:\n').replace('rules: [no-console, clear-errors]', 'rules: [no-console, clear-errors, a-rule]'));
          write(r, '.lawcheck/rules/a-rule.md', 'Report nothing.\n');
        },
      },
    );
  });
});

test('test 60: at most reviewer.parallel requests are in flight', async () => {
  const slow = (request: { prompt: string }) => ({ ...openai(defaultAnswer(request.prompt)), delayMs: 300 }) as never;
  const five = (r: string) => {
    for (const name of ['a', 'b', 'c', 'd', 'e']) write(r, `src/core/${name}.ts`, 'export const x = 1;\n');
  };
  await withFake(async (fake) => {
    await withR(
      async (r) => {
        five(r);
        const result = await run(r, fake, ['--review', '--base', 'main']);
        assert.equal(result.code, 0, result.stdout);
        assert.equal(fake.requests.length, 5);
        assert.equal(fake.maxInFlight(), 2);
      },
      config(REVIEWER_CONFIG + '  parallel: 2\n'),
    );
  }, slow);
  await withFake(async (fake) => {
    await withR(async (r) => {
      five(r);
      const result = await run(r, fake, ['--review', '--base', 'main']);
      assert.equal(result.code, 0, result.stdout);
      assert.equal(fake.requests.length, 5);
      assert.equal(fake.maxInFlight(), 4);
    });
  }, slow);
});

test('test 61: the cap on calls', async () => {
  const three = (r: string) => {
    write(r, F_PATH, F);
    write(r, 'src/core/a.ts', 'export const x = 1;\n');
    write(r, 'src/core/b.ts', 'export const x = 1;\n');
  };
  await withFake(async (fake) => {
    await withR(async (r) => {
      three(r);
      const capped = await run(r, fake, ['--review', '--max-calls', '2', '--base', 'main']);
      assert.equal(capped.code, 2);
      const line = errorLine(capped.stdout, 'error[too-many-reviews]  ');
      assert.ok(line && /\b3\b/.test(line) && /\b2\b/.test(line), capped.stdout);
      assert.equal(fake.requests.length, 0);
    });
    await withR(async (r) => {
      three(r);
      const enough = await run(r, fake, ['--review', '--max-calls', '3', '--base', 'main']);
      assert.equal(enough.code, 1, enough.stdout);
      assert.equal(fake.requests.length, 3);
    });
  });
  await withFake(async (fake) => {
    await withR(
      async (r) => {
        three(r);
        const capped = await run(r, fake, ['--review', '--base', 'main']);
        assert.equal(capped.code, 2);
        assert.ok(errorLine(capped.stdout, 'error[too-many-reviews]  '), capped.stdout);
        assert.equal(fake.requests.length, 0);
        const plain = await run(r, fake, ['--base', 'main', '--json']);
        const document = JSON.parse(plain.stdout);
        assert.deepEqual(document.next, {
          command: null,
          text: "3 reviewer calls are needed and reviewer.max_calls is 2; ask the user to raise reviewer.max_calls in .lawcheck/config.yaml",
        });
        const raised = await run(r, fake, ['--review', '--max-calls', '3', '--base', 'main']);
        assert.equal(raised.code, 1, raised.stdout);
        assert.equal(fake.requests.length, 3);
      },
      config(REVIEWER_CONFIG + '  max_calls: 2\n'),
    );
  });
  await reviewF(() => openai('fine'), (result, fake) => {
    assert.equal(result.code, 2);
    assert.ok(errorLine(result.stdout, 'src/core/refund.ts  error[reviewer-bad-answer]  clear-errors'), result.stdout);
    assert.equal(fake.requests.length, 1);
  }, ['--review', '--max-calls', '1', '--base', 'main']);
  await reviewF(() => ({ status: 429, body: '{}' }), (result, fake) => {
    assert.equal(result.code, 2);
    assert.ok(errorLine(result.stdout, UNREACHABLE)?.includes('429'), result.stdout);
    assert.equal(fake.requests.length, 1);
  }, ['--review', '--max-calls', '1', '--base', 'main']);
});

test('test 62: a prompt larger than reviewer.max_chars is never sent', async () => {
  const line = 'src/core/refund.ts  error[too-large-to-review]  the prompt for clear-errors holds 2127 characters; reviewer.max_chars is 2126';
  await withFake(async (fake) => {
    await withR(
      async (r) => {
        write(r, F_PATH, F);
        for (const args of [['--base', 'main'], ['--review', '--base', 'main']]) {
          const result = await run(r, fake, args);
          assert.ok(findingLines(result.stdout).includes(line), result.stdout);
          assert.equal(result.code, 1);
        }
        assert.equal(fake.requests.length, 0);
      },
      config(REVIEWER_CONFIG + '  max_chars: 2126\n'),
    );
    await withR(
      async (r) => {
        write(r, F_PATH, F);
        await run(r, fake, ['--review', '--base', 'main']);
        assert.equal(fake.requests.length, 1);
      },
      config(REVIEWER_CONFIG + '  max_chars: 2127\n'),
    );
  });
});

function anthropicRequest(request: Recorded): void {
  assert.equal(request.path, '/v1/messages');
  assert.equal(request.headers['x-api-key'], 'k1');
  assert.equal(request.headers['anthropic-version'], '2023-06-01');
  assert.equal(request.headers['content-type'], 'application/json');
  assert.deepEqual(Object.keys(request.json), ['model', 'max_tokens', 'temperature', 'messages']);
  assert.equal(request.json.model, 'test-model');
  assert.equal(request.json.max_tokens, 8192);
  assert.equal(request.json.temperature, 0);
  assert.deepEqual(request.json.messages, [{ role: 'user', content: PROMPT_F }]);
  assert.ok(!JSON.stringify(request.headers).includes('k3'));
}

test('test 65: anthropic', async () => {
  const anthropicConfig = config('reviewer:\n  provider: anthropic\n  model: test-model\n');
  const speaks = (request: { path: string; prompt: string }) =>
    request.path === '/v1/messages' ? anthropic(defaultAnswer(request.prompt)) : { status: 404, body: '' };
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F);
      const result = await run(r, fake, ['--review', '--base', 'main'], { env: { LAWCHECK_REVIEWER_KEY: 'k1', ANTHROPIC_API_KEY: 'k3' } });
      assert.equal(result.stdout, SECOND);
      assert.equal(result.code, 1);
      anthropicRequest(fake.requests[0]!);
    }, anthropicConfig);
  }, speaks);
  await withFake(
    async (fake) => {
      await withR(async (r) => {
        write(r, F_PATH, F);
        const result = await run(r, fake, ['--review', '--base', 'main'], { env: { LAWCHECK_REVIEWER_KEY: 'k1', ANTHROPIC_API_KEY: 'k3' } });
        assert.equal(result.stdout, SECOND);
        assert.equal(result.code, 1);
      }, anthropicConfig);
    },
    (request) => {
      const answer = defaultAnswer(request.prompt);
      const cut = answer.indexOf('neither') + 3;
      return anthropic(answer.slice(0, cut), answer.slice(cut));
    },
  );
  const second = await startFake();
  try {
    await withFake(
      async (fake) => {
        await withR(async (r) => {
          write(r, F_PATH, F);
          const result = await run(r, fake, ['--review', '--base', 'main'], { env: { LAWCHECK_REVIEWER_KEY: 'k1', ANTHROPIC_API_KEY: 'k3' } });
          assert.equal(result.code, 2);
          assert.ok(errorLine(result.stdout, UNREACHABLE)?.includes('307'), result.stdout);
          assert.equal(second.requests.length, 0);
        }, anthropicConfig);
      },
      () => ({ status: 307, headers: { location: `${second.url}/messages` }, body: '' }),
    );
  } finally {
    await second.close();
  }
  await withFake(async (fake) => {
    for (const env of [{ ANTHROPIC_API_KEY: 'k3' }, { LAWCHECK_REVIEWER_ENDPOINT: undefined }]) {
      await withR(async (r) => {
        write(r, F_PATH, F);
        const result = await run(r, fake, ['--review', '--base', 'main'], { env });
        assert.ok(result.stdout.split('\n').some((line) => line.startsWith('error[reviewer-unreachable]  ')), result.stdout);
        assert.equal(result.code, 2);
      }, anthropicConfig);
    }
    assert.equal(fake.requests.length, 0);
  }, speaks);
});

test('R-88: the test entry of the tool refuses a limit as long as the one the tool ships, and no program the tool starts sees its variable', async () => {
  await withR(async (r, dir) => {
    write(r, F_PATH, F);
    const env = claudeEnv(dir, 'answer');
    const refused = await startLawcheck(r, ['check', '--review', '--base', 'main'], { env, limits: { ruleMs: LIMITS.ruleMs }, stderr: `${LIMITS_VARIABLE} gives ruleMs ${LIMITS.ruleMs}, and a test limit is shorter than the shipped ${LIMITS.ruleMs}\n` }).ended;
    assert.equal(refused.code, 1);
    assert.equal(refused.stdout, '');
    assert.ok(!existsSync(join(dir, 'record.json')), 'the refused tool called claude');
    const result = await startLawcheck(r, ['check', '--review', '--base', 'main'], { env, limits: { ruleMs: TEST_RULE_MS } }).ended;
    assert.equal(result.stdout, SECOND);
    assert.equal(result.code, 1);
    const seen = JSON.parse(readFileSync(join(dir, 'record.json'), 'utf8')) as { env: Record<string, string> };
    assert.ok(Object.keys(seen.env).length > 0);
    assert.equal(seen.env[LIMITS_VARIABLE], undefined);
  }, config(CLAUDE_CONFIG));
});

test('test 92: a connection that gave no answer names its cause', async () => {
  await withR(async (r) => {
    write(r, F_PATH, F);
    const result = await run(r, null, ['--review', '--base', 'main'], { env: { LAWCHECK_REVIEWER_ENDPOINT: 'http://127.0.0.1:9/v1' } });
    const errors = result.stdout.split('\n').filter((line) => /(^|  )error\[[a-z0-9-]+\]  /.test(line));
    assert.deepEqual(errors, ['src/core/refund.ts  error[reviewer-unreachable]  clear-errors: http://127.0.0.1:9/v1 names a port that fetch refuses to call (bad port)']);
    assert.doesNotMatch(result.stdout + result.stderr, /TypeError/);
    assert.equal(result.code, 2);
  });
});

test('test 93: a key an HTTP header cannot carry stops the run before any call', async () => {
  const expectRefused = (result: { stdout: string; stderr: string; code: number | null }, line: string, secrets: string[]) => {
    const errors = result.stdout.split('\n').filter((text) => /(^|  )error\[[a-z0-9-]+\]  /.test(text));
    assert.deepEqual(errors, [line], result.stdout);
    for (const secret of secrets) assert.ok(!(result.stdout + result.stderr).includes(secret), secret);
    assert.equal(result.code, 2);
  };
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F);
      const result = await run(r, fake, ['--review', '--base', 'main'], { env: { LAWCHECK_REVIEWER_KEY: 'k1\nk2' } });
      expectRefused(result, 'error[reviewer-unreachable]  openai-compatible cannot be called: LAWCHECK_REVIEWER_KEY holds a character an HTTP header cannot carry', ['k1', 'k2']);
      assert.equal(fake.requests.length, 0);
    });
  });
  await withR(
    async (r) => {
      write(r, F_PATH, F);
      const result = await run(r, null, ['--review', '--base', 'main'], { env: { ANTHROPIC_API_KEY: 'k3\tk4' } });
      expectRefused(result, 'error[reviewer-unreachable]  anthropic cannot be called: ANTHROPIC_API_KEY holds a character an HTTP header cannot carry', ['k3', 'k4']);
    },
    config('reviewer:\n  provider: anthropic\n  model: test-model\n'),
  );
});
