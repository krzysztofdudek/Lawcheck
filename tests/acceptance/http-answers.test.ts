import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultAnswer, startFake, withFake } from './fake-reviewer.ts';
import type { Fake, Recorded, Reply } from './fake-reviewer.ts';
import { F, F_PATH, run, SECOND, withR, write } from './helpers.ts';
import { HTTP_TIMEOUT_RUN_MS, RESEND_WAIT_MS } from '../numbers.ts';
import { AGAIN, HTTP, type Http, UNREACHABLE, after, configOf, failedWith, stopped } from './http-bench.ts';

const PASSED = 'lawcheck: PASS  1 changed file (against main), 1 waiver, 1 reviewer call\nnote: this change adds 1 waiver: clear-errors at src/core/refund.ts:3\n';

interface Case {
  name: string;
  // The case proves that the tool waits.
  realClock?: true;
  respond: (http: Http) => (request: Recorded) => Reply;
  extra?: string;
  expect: (result: { stdout: string; stderr: string; code: number | null; ms: number }, fake: Fake, http: Http) => void;
}

const baseOf = (http: Http, fake: Fake) => (http.provider === 'ollama' ? fake.base : fake.url);

const keyFixOf = (http: Http, fake: Fake) =>
  http.provider === 'ollama' ? `the server at ${fake.base} wants a key, which this provider never sends; ask the user to set reviewer.provider in .lawcheck/config.yaml to openai-compatible and LAWCHECK_REVIEWER_KEY to the key` : 'check the key in LAWCHECK_REVIEWER_KEY';

function badTwice(result: { stdout: string; code: number | null }, fake: Fake) {
  const line = result.stdout.split('\n')[2]!;
  assert.ok(line.startsWith('src/core/refund.ts  error[reviewer-bad-answer]  clear-errors: the answer is no verdict twice ('), result.stdout.slice(0, 500));
  assert.equal(result.stdout, after(stopped(line, 'reviewer-bad-answer', 'run the same command again; what was answered is kept, so it asks only the rest'), fake.requests.length));
  assert.equal(result.code, 2);
  assert.equal(fake.requests.length, 2);
}

const CASES: Case[] = [
  {
    name: 'a pass',
    respond: (http) => () => http.reply('{"verdict":"pass","findings":[]}'),
    expect: (result, fake) => {
      assert.equal(result.stdout, PASSED);
      assert.equal(result.code, 0);
      assert.equal(fake.requests.length, 1);
    },
  },
  {
    name: 'a fail with lines',
    respond: (http) => (request) => http.reply(defaultAnswer(request.prompt)),
    expect: (result, fake) => {
      assert.equal(result.stdout, SECOND);
      assert.equal(result.code, 1);
      assert.equal(fake.requests.length, 1);
    },
  },
  { name: 'a malformed answer', respond: (http) => () => http.reply('fine'), expect: (result, fake) => badTwice(result, fake) },
  { name: 'a reply without the answer', respond: (http) => () => ({ body: http.empty }), expect: (result, fake) => badTwice(result, fake) },
  { name: 'an answer of 3 MiB', respond: (http) => () => http.reply('x'.repeat(3 * 1024 * 1024)), expect: (result, fake) => badTwice(result, fake) },
  {
    name: 'HTTP 500',
    respond: () => () => ({ status: 500, body: 'oops' }),
    expect: (result, fake, http) => {
      assert.equal(result.stdout, after(failedWith('HTTP 500 Internal Server Error', `wait until the reviewer at ${baseOf(http, fake)} works again`), fake.requests.length));
      assert.equal(result.code, 2);
      assert.equal(fake.requests.length, 1);
    },
  },
  {
    name: 'HTTP 401 with the error of the vendor',
    respond: (http) => () => ({ status: 401, body: http.error }),
    expect: (result, fake, http) => {
      assert.equal(result.stdout, after(failedWith('HTTP 401 Unauthorized: bad key', keyFixOf(http, fake)), fake.requests.length));
      assert.equal(result.code, 2);
      assert.equal(fake.requests.length, 1);
    },
  },
  {
    name: 'HTTP 429 once',
    realClock: true,
    respond: (http) => (request) => (request.index === 0 ? { status: 429, body: '{}' } : http.reply(defaultAnswer(request.prompt))),
    expect: (result, fake) => {
      assert.equal(result.stdout, SECOND.replace('1 reviewer call', '2 reviewer calls'));
      assert.equal(result.code, 1);
      assert.equal(fake.requests.length, 2);
      assert.ok(fake.requests[1]!.start - fake.requests[0]!.start >= RESEND_WAIT_MS);
    },
  },
  {
    name: 'a redirect',
    respond: () => () => ({ status: 307, headers: { location: 'http://127.0.0.1:9/v1' }, body: '' }),
    expect: (result, fake) => {
      assert.equal(result.stdout, after(failedWith('HTTP 307 Temporary Redirect', 'set LAWCHECK_REVIEWER_ENDPOINT to the address that answers without a redirect'), fake.requests.length));
      assert.equal(fake.requests.length, 1);
    },
  },
  {
    name: 'an HTML page',
    respond: () => () => ({ status: 200, headers: { 'content-type': 'text/html' }, body: '<html><body>Sign in</body></html>' }),
    expect: (result, fake, http) => {
      assert.equal(result.stdout, after(failedWith('HTTP 200, and the reply is no JSON', `check that ${baseOf(http, fake)} is the address of the provider's API`), fake.requests.length));
      assert.equal(fake.requests.length, 1);
    },
  },
  ...(['a closed connection', 'a cut reply'] as const).map(
    (name): Case => ({
      name,
      respond: (http) => (request) => (name === 'a closed connection' ? { close: true } : { cut: (http.reply(defaultAnswer(request.prompt)) as { body: string }).body.slice(0, 40) }),
      expect: (result, fake, http) => {
        const base = baseOf(http, fake);
        const line = result.stdout.split('\n')[2]!;
        assert.ok(line.startsWith(`${UNREACHABLE}clear-errors: the connection to ${base} ended before the reply did (`), result.stdout);
        assert.equal(result.stdout, after(stopped(line, 'reviewer-unreachable', `start the server at ${base}, or correct LAWCHECK_REVIEWER_ENDPOINT, ${AGAIN}`), fake.requests.length));
        assert.equal(result.code, 2);
        assert.equal(fake.requests.length, 2);
      },
    }),
  ),
  {
    name: 'a reply over 4 MiB',
    respond: (http) => () => http.reply('x'.repeat(4 * 1024 * 1024)),
    expect: (result, fake, http) => {
      assert.equal(result.stdout, after(failedWith('the reply holds more than 4 MiB, so it is not read', `check that ${baseOf(http, fake)} is the address of the provider's API`), fake.requests.length));
      assert.equal(result.code, 2);
      assert.equal(fake.requests.length, 1);
    },
  },
  {
    name: 'a timeout',
    respond: () => () => ({ hang: true }),
    extra: '  timeout: 1\n',
    expect: (result, fake, http) => {
      assert.equal(result.stdout, after(failedWith('the reviewer gave no answer within 1 seconds', `run it once more; when it runs out of time again, ask the user to raise reviewer.timeout (now 1) in .lawcheck/config.yaml`), fake.requests.length));
      assert.ok(result.ms < HTTP_TIMEOUT_RUN_MS, `${result.ms} ms`);
      assert.equal(fake.requests.length, 1);
    },
  },
];

async function answers(http: Http): Promise<void> {
  {
    await Promise.all(
      CASES.map((one) =>
        withFake(
          async (fake) => {
            await withR(async (r) => {
              write(r, F_PATH, F);
              const result = await run(r, fake, ['--review', '--base', 'main'], { env: http.env(fake), expect: { realClock: one.realClock === true } });
              try {
                one.expect(result, fake, http);
                assert.equal(result.stderr, `lawcheck: 1 reviewer call to ${http.provider}\n`);
              } catch (error) {
                (error as Error).message = `${http.provider}, ${one.name}: ${(error as Error).message}`;
                throw error;
              }
              assert.ok(fake.requests.every((request) => request.path === http.path), `${http.provider}, ${one.name}: ${fake.requests.map((q) => q.path).join(', ')}`);
            }, configOf(http.provider, one.extra));
          },
          one.respond(http),
        ),
      ),
    );
    const gone = await startFake();
    const base = http.provider === 'ollama' ? gone.base : gone.url;
    await gone.close();
    await withR(async (r) => {
      write(r, F_PATH, F);
      const result = await run(r, null, ['--review', '--base', 'main'], { env: { ...http.env(gone), LAWCHECK_REVIEWER_ENDPOINT: base } });
      assert.equal(result.stdout, after(failedWith(`nothing answers at ${base}: the connection was refused (ECONNREFUSED)`, `start the server at ${base}, or correct LAWCHECK_REVIEWER_ENDPOINT`), 2), http.provider);
      assert.equal(result.code, 2);
    }, configOf(http.provider));
  }
}

test('test 403: what openai answers', () => answers(HTTP[0]!));

test('test 403: what google answers', () => answers(HTTP[1]!));

test('test 403: what ollama answers', () => answers(HTTP[2]!));
