import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { anthropic, defaultAnswer, google, ollama, openai, startFake, whyOf, withFake, writeFakeProgram } from './fake-reviewer.ts';
import type { Recorded, Reply } from './fake-reviewer.ts';
import { F, F_PATH, lawcheck, pathWith, run, SECOND, withR, write } from './helpers.ts';
import { fakeWrites, testFolder } from '../harness/tool.ts';
import { RESEND_LEFT_BOUND_MS, RESEND_REPLY_DELAY_MS } from '../numbers.ts';
import { after, configOf, failedWith } from './http-bench.ts';
import { lateBy } from '../harness/time.ts';

function placeless(stdout: string, message: string, next: string): string {
  return `lawcheck: ERROR  1 error\n\nerror[reviewer-unreachable]  ${message}\n  why:  ${whyOf('reviewer-unreachable')}\n\nnext: ${next}\n`;
}

function filesUnder(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...filesUnder(path));
    else found.push(path);
  }
  return found;
}

const KEYED: { provider: string; own: string | null; header: (request: Recorded) => string | undefined }[] = [
  { provider: 'anthropic', own: 'ANTHROPIC_API_KEY', header: (request) => request.headers['x-api-key'] as string | undefined },
  { provider: 'openai', own: 'OPENAI_API_KEY', header: (request) => request.headers.authorization as string | undefined },
  { provider: 'google', own: 'GOOGLE_API_KEY', header: (request) => request.headers['x-goog-api-key'] as string | undefined },
  { provider: 'openai-compatible', own: null, header: (request) => request.headers.authorization as string | undefined },
  { provider: 'ollama', own: null, header: () => undefined },
];

const VENDOR_KEYS = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GOOGLE_API_KEY'];

const LAWCHECK_VARIABLES = ['LAWCHECK_REVIEWER_ENDPOINT', 'LAWCHECK_REVIEWER_KEY'];

const SIGN_IN: Record<string, string[]> = {
  claude: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'],
  codex: ['OPENAI_API_KEY', 'CODEX_API_KEY'],
  gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  copilot: ['COPILOT_GITHUB_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN', 'COPILOT_PROVIDER_API_KEY', 'COPILOT_PROVIDER_API_KEY_COMMAND', 'COPILOT_PROVIDER_BEARER_TOKEN'],
};

const PROGRAM_PROVIDERS = [['claude-code', 'claude'], ['codex', 'codex'], ['gemini-cli', 'gemini'], ['copilot-cli', 'copilot']] as const;

function leftNothing(where: string, texts: string[], files: string[], secrets: string[]) {
  for (const text of texts) for (const secret of secrets) assert.ok(!text.includes(secret), `${where}: ${text.slice(0, 500)}`);
  for (const file of files) {
    const text = readFileSync(file, 'latin1');
    for (const secret of secrets) assert.ok(!text.includes(secret), `${where}: ${file}`);
  }
}

async function httpCanary(keyed: (typeof KEYED)[number]): Promise<void> {
  const canary = `canary-${randomBytes(12).toString('hex')}`;
  const own = `own-${randomBytes(12).toString('hex')}`;
  const others = Object.fromEntries(VENDOR_KEYS.filter((name) => name !== keyed.own).map((name) => [name, `other-${randomBytes(12).toString('hex')}`]));
  const replies = (request: Recorded): Reply => {
    if (request.index === 1) return { status: 500, body: '{"error":{"message":"overloaded"}}' };
    const answer = defaultAnswer(request.prompt);
    if (keyed.provider === 'anthropic') return anthropic(answer);
    if (keyed.provider === 'google') return google(answer);
    if (keyed.provider === 'ollama') return ollama(answer);
    return openai(answer);
  };
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F);
      const folder = testFolder('lawcheck-canary-');
      const tmp = folder.dir;
      try {
        const env: NodeJS.ProcessEnv = {
          LAWCHECK_REVIEWER_ENDPOINT: keyed.provider === 'ollama' ? fake.base : fake.url,
          LAWCHECK_REVIEWER_KEY: canary,
          ...(keyed.own === null ? {} : { [keyed.own]: own }),
          ...others,
          TMPDIR: tmp,
          TMP: tmp,
          TEMP: tmp,
        };
        const outputs: string[] = [];
        for (const args of [['check', '--review', '--base', 'main'], ['check', '--review', '--base', 'main', '--json', '--full'], ['doctor', '--base', 'main', '--reviewer'], ['doctor', '--base', 'main', '--json']]) {
          const result = await lawcheck(r, args, env);
          outputs.push(result.stdout, result.stderr);
        }
        const secrets = [canary, own, ...Object.values(others)];
        leftNothing(keyed.provider, outputs, [...filesUnder(r).filter((path) => !path.startsWith(join(r, '.git'))), ...filesUnder(tmp)], secrets);
        assert.ok(fake.requests.length >= 3, `${keyed.provider}: ${fake.requests.length} requests`);
        for (const request of fake.requests) {
          const all = JSON.stringify(request.headers) + request.body + request.path;
          for (const value of [own, ...Object.values(others)]) assert.ok(!all.includes(value), `${keyed.provider}: a key travelled where it was not given`);
          if (keyed.provider === 'ollama') assert.ok(!all.includes(canary), 'ollama sent a key');
          else {
            assert.ok(keyed.header(request)?.endsWith(canary), `${keyed.provider}: ${keyed.header(request)}`);
            assert.equal(all.split(canary).length, 2, `${keyed.provider}: the key is in more than its header`);
          }
        }
      } finally {
        folder.remove();
      }
    }, configOf(keyed.provider, '  parallel: 1\n'));
  }, replies);
}

async function programCanary([provider, name]: (typeof PROGRAM_PROVIDERS)[number]): Promise<void> {
  await withR(async (r, dir) => {
    write(r, F_PATH, F);
    const folder = testFolder('lawcheck-canary-');
    const tmp = folder.dir;
    try {
      const secrets = Object.fromEntries([...LAWCHECK_VARIABLES, ...Object.values(SIGN_IN).flat()].map((variable) => [variable, `canary-${randomBytes(12).toString('hex')}`]));
      const upper = name.toUpperCase();
      fakeWrites(dir, ['record.json']);
      const env: NodeJS.ProcessEnv = { ...secrets, PATH: pathWith(writeFakeProgram(join(dir, 'bin'), name)), [`FAKE_${upper}_RECORD`]: join(dir, 'record.json'), TMPDIR: tmp, TMP: tmp, TEMP: tmp };
      const outputs: string[] = [];
      for (const args of [['check', '--review', '--base', 'main'], ['doctor', '--base', 'main', '--reviewer']]) {
        const result = await lawcheck(r, args, env);
        outputs.push(result.stdout, result.stderr);
      }
      const seen = JSON.parse(readFileSync(join(dir, 'record.json'), 'utf8')) as { env: Record<string, string> };
      const got = Object.keys(seen.env).filter((key) => key in secrets).sort();
      assert.deepEqual(got, [...SIGN_IN[name]].sort(), `${provider} got ${got.join(', ')}`);
      for (const variable of SIGN_IN[name]) assert.equal(seen.env[variable], secrets[variable], `${provider}: ${variable}`);
      const foreign = Object.entries(secrets).filter(([variable]) => !SIGN_IN[name].includes(variable)).map(([, value]) => value);
      leftNothing(provider, [JSON.stringify(seen.env)], [], foreign);
      leftNothing(provider, outputs, [...filesUnder(r).filter((path) => !path.startsWith(join(r, '.git'))), ...filesUnder(tmp)], Object.values(secrets));
    } finally {
      folder.remove();
    }
  }, configOf(provider));
}

test('test 404: the key canary', async () => {
  await Promise.all(KEYED.map(httpCanary));
  await Promise.all(PROGRAM_PROVIDERS.map(programCanary));
});

test('test 405: a key under a provider name goes to that provider alone', async () => {
  const second = await startFake();
  try {
    for (const provider of ['openai', 'google']) {
      await withFake(
        async (fake) => {
          await withR(async (r) => {
            write(r, F_PATH, F);
            const keys = { LAWCHECK_REVIEWER_KEY: 'k1', ANTHROPIC_API_KEY: 'k3', OPENAI_API_KEY: 'k2', GOOGLE_API_KEY: 'k4' };
            const result = await run(r, fake, ['--review', '--base', 'main'], { env: keys });
            assert.equal(result.stdout, after(failedWith('HTTP 307 Temporary Redirect', 'set LAWCHECK_REVIEWER_ENDPOINT to the address that answers without a redirect'), fake.requests.length));
            assert.equal(result.code, 2);
            assert.equal(second.requests.length, 0);
            assert.equal(fake.requests.length, 1);
            const sent = JSON.stringify(fake.requests[0]!.headers) + fake.requests[0]!.body + fake.requests[0]!.path;
            for (const key of ['k2', 'k3', 'k4']) assert.ok(!sent.includes(key), `${provider}: ${key}`);
            assert.ok(sent.includes('k1'));
          }, configOf(provider));
        },
        () => ({ status: 307, headers: { location: `${second.url}/chat/completions` }, body: '' }),
      );
    }
  } finally {
    await second.close();
  }
  for (const [provider, name] of PROGRAM_PROVIDERS) {
    await withR(async (r, dir) => {
      write(r, F_PATH, F);
      const keys = { LAWCHECK_REVIEWER_KEY: 'k1', LAWCHECK_REVIEWER_ENDPOINT: 'http://127.0.0.1:1/v1', ANTHROPIC_API_KEY: 'k3', OPENAI_API_KEY: 'k2', GOOGLE_API_KEY: 'k4', GEMINI_API_KEY: 'k5', GH_TOKEN: 'k6' };
      const upper = name.toUpperCase();
      fakeWrites(dir, ['record.json']);
      const result = await run(r, null, ['--review', '--base', 'main'], { env: { ...keys, PATH: pathWith(writeFakeProgram(join(dir, 'bin'), name)), [`FAKE_${upper}_RECORD`]: join(dir, 'record.json') } });
      assert.equal(result.stdout, SECOND, provider);
      const seen = JSON.parse(readFileSync(join(dir, 'record.json'), 'utf8')) as { env: Record<string, string> };
      const arrived = Object.entries(keys).filter(([variable]) => variable in seen.env).map(([variable]) => variable).sort();
      assert.deepEqual(arrived, Object.keys(keys).filter((variable) => SIGN_IN[name].includes(variable)).sort(), provider);
    }, configOf(provider));
  }
});

test('test 411: the timeout bounds a request and its resend', async () => {
  for (const [name, reply] of [['429', { status: 429, body: '{}', delayMs: RESEND_REPLY_DELAY_MS }], ['a dropped connection', { close: true }]] as const) {
    await withFake(
      async (fake) => {
        await withR(async (r) => {
          write(r, F_PATH, F);
          const result = await run(r, fake, ['--review', '--base', 'main']);
          assert.equal(result.code, 2, `${name}: ${result.stdout}`);
          if (name === '429') {
            assert.equal(result.stdout, after(failedWith('HTTP 429 Too Many Requests', "wait until the provider's rate limit allows another call"), fake.requests.length));
            assert.equal(fake.requests.length, 1);
          } else {
            assert.equal(result.stdout, after(failedWith('the reviewer gave no answer within 3 seconds', `run it once more; when it runs out of time again, ask the user to raise reviewer.timeout (now 3) in .lawcheck/config.yaml`), fake.requests.length));
            assert.equal(fake.requests.length, 2);
            const resend = fake.requests[1]!;
            assert.ok(resend.end - resend.start < RESEND_LEFT_BOUND_MS, `the resend lasted ${resend.end - resend.start} ms with 0.5 seconds left`);
          }
        }, configOf('openai-compatible', '  timeout: 3\n'));
      },
      name === '429' ? () => reply : async (request) => {
        if (request.index === 0) {
          await lateBy(RESEND_REPLY_DELAY_MS);
          return { close: true };
        }
        return { hang: true };
      },
    );
  }
});

test('test 412: doctor asks the Ollama server whether it is there, and names its address', async () => {
  await withFake(
    async (fake) => {
      await withR(async (r) => {
        const result = await lawcheck(r, ['doctor', '--base', 'main'], { LAWCHECK_REVIEWER_ENDPOINT: fake.base });
        assert.ok(result.stdout.split('\n').includes(`ok  reviewer  1 reviewer rule; ollama can be called at ${fake.base} (lawcheck doctor --reviewer makes one call)`), result.stdout);
        assert.equal(result.code, 0);
        assert.deepEqual(fake.requests.map((request) => `${request.method} ${request.path}`), ['GET /api/version']);
      }, configOf('ollama'));
    },
    (request) => (request.path === '/api/version' ? { body: '{"version":"0.40.16"}' } : { status: 404, body: '' }),
  );
  await withFake(
    async (fake) => {
      await withR(async (r) => {
        const result = await lawcheck(r, ['doctor', '--base', 'main'], { LAWCHECK_REVIEWER_ENDPOINT: fake.base });
        assert.ok(result.stdout.split('\n').includes(`fail  reviewer  1 reviewer rule; ollama cannot be called: ${fake.base}/api/version answered HTTP 404, so no Ollama server is there`), result.stdout);
        assert.ok(result.stdout.split('\n').includes('  next: set LAWCHECK_REVIEWER_ENDPOINT to the address of the Ollama server, then run lawcheck doctor'), result.stdout);
        assert.equal(result.code, 2);
      }, configOf('ollama'));
    },
    () => ({ status: 404, body: '' }),
  );
  const gone = await startFake();
  await gone.close();
  await withR(async (r) => {
    const result = await lawcheck(r, ['doctor', '--base', 'main'], { LAWCHECK_REVIEWER_ENDPOINT: gone.base });
    assert.ok(result.stdout.split('\n').includes(`fail  reviewer  1 reviewer rule; ollama cannot be called: nothing answers at ${gone.base}: the connection was refused (ECONNREFUSED)`), result.stdout);
    assert.ok(result.stdout.split('\n').includes(`  next: start the server at ${gone.base}, or set LAWCHECK_REVIEWER_ENDPOINT to the address where it runs, then run lawcheck doctor`), result.stdout);
    assert.equal(result.code, 2);
  }, configOf('ollama'));
});

test('test 413: the next line of a reviewer that cannot be called names the fix', async () => {
  const review = 'then run lawcheck check --review --base main';
  const cases: [string, NodeJS.ProcessEnv, string, string][] = [
    ['anthropic', {}, 'anthropic cannot be called: anthropic needs a key in ANTHROPIC_API_KEY or LAWCHECK_REVIEWER_KEY', `set ANTHROPIC_API_KEY to your anthropic key, ${review}`],
    ['openai', { LAWCHECK_REVIEWER_ENDPOINT: 'http://127.0.0.1:1/v1', OPENAI_API_KEY: 'k2' }, 'openai cannot be called: with LAWCHECK_REVIEWER_ENDPOINT set, openai sends LAWCHECK_REVIEWER_KEY alone, and it is not set', `set LAWCHECK_REVIEWER_KEY to the key for http://127.0.0.1:1/v1, or unset LAWCHECK_REVIEWER_ENDPOINT to call https://api.openai.com/v1 with OPENAI_API_KEY, ${review}`],
    ['google', { GOOGLE_API_KEY: 'k\n4' }, 'google cannot be called: GOOGLE_API_KEY holds a character an HTTP header cannot carry', `set GOOGLE_API_KEY to the key alone, with no space or line break, ${review}`],
    ['openai-compatible', {}, 'openai-compatible cannot be called: openai-compatible needs the address of its endpoint in LAWCHECK_REVIEWER_ENDPOINT', `set LAWCHECK_REVIEWER_ENDPOINT to the base address of the server, such as http://localhost:8000/v1, ${review}`],
    ['ollama', { LAWCHECK_REVIEWER_ENDPOINT: 'ftp://h' }, 'ollama cannot be called: LAWCHECK_REVIEWER_ENDPOINT is no http: or https: address', `set LAWCHECK_REVIEWER_ENDPOINT to an http: or https: address with no user, password, query or fragment, ${review}`],
  ];
  await Promise.all(
    cases.map(([provider, env, message, next]) =>
      withR(async (r) => {
        write(r, F_PATH, F);
        const result = await run(r, null, ['--review', '--base', 'main'], { env });
        assert.equal(result.stdout, placeless(result.stdout, message, next), provider);
        assert.equal(result.stderr, '');
        assert.equal(result.code, 2);
      }, configOf(provider, '  max_calls: 50\n')),
    ),
  );
});
