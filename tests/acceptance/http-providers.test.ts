import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anthropic, defaultAnswer, google, ollama, openai, withFake } from './fake-reviewer.ts';
import type { Fake, Recorded, Reply } from './fake-reviewer.ts';
import { F, F_PATH, lawcheck, PROMPT_F, run, SECOND, withR, write } from './helpers.ts';
import { HTTP, type Http, UNREACHABLE, configOf } from './http-bench.ts';

function errorLine(stdout: string, prefix: string): string | undefined {
  return stdout.split('\n').find((line) => line.startsWith(prefix));
}

function unready(stdout: string): boolean {
  return stdout.split('\n').some((line) => line.startsWith('error[reviewer-unreachable]  '));
}

function speaking(http: Http, answer: (request: Recorded) => Reply) {
  return (request: Recorded) => (request.path === http.path ? answer(request) : { status: 404, body: '' });
}

test('test 400: openai', async () => {
  const http = HTTP[0]!;
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F);
      const result = await run(r, fake, ['--review', '--base', 'main'], { env: { LAWCHECK_REVIEWER_KEY: 'k1', OPENAI_API_KEY: 'k2' } });
      assert.equal(result.stdout, SECOND);
      assert.equal(result.code, 1);
      const request = fake.requests[0]!;
      assert.equal(request.path, '/v1/chat/completions');
      assert.equal(request.headers.authorization, 'Bearer k1');
      assert.equal(request.headers['content-type'], 'application/json');
      assert.deepEqual(Object.keys(request.json), ['model', 'messages', 'response_format']);
      assert.equal(request.json.model, 'test-model');
      assert.deepEqual(request.json.response_format, { type: 'json_object' });
      assert.deepEqual(request.json.messages, [{ role: 'user', content: PROMPT_F }]);
      assert.ok(!JSON.stringify(request.headers).includes('k2'));
    }, configOf('openai'));
    for (const env of [{ OPENAI_API_KEY: 'k2' }, { LAWCHECK_REVIEWER_ENDPOINT: undefined }]) {
      await withR(async (r) => {
        write(r, F_PATH, F);
        const result = await run(r, fake, ['--review', '--base', 'main'], { env });
        assert.ok(unready(result.stdout), result.stdout);
        assert.equal(result.code, 2);
      }, configOf('openai'));
    }
    assert.equal(fake.requests.length, 1);
  }, speaking(http, (request) => openai(defaultAnswer(request.prompt))));
});

test('test 401: google', async () => {
  const http = HTTP[1]!;
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F);
      const result = await run(r, fake, ['--review', '--base', 'main'], { env: { LAWCHECK_REVIEWER_KEY: 'k1', GOOGLE_API_KEY: 'k4' } });
      assert.equal(result.stdout, SECOND);
      assert.equal(result.code, 1);
      const request = fake.requests[0]!;
      assert.equal(request.path, '/v1/models/test-model:generateContent');
      assert.equal(request.headers['x-goog-api-key'], 'k1');
      assert.equal(request.headers.authorization, undefined);
      assert.deepEqual(request.json, {
        contents: [{ role: 'user', parts: [{ text: PROMPT_F }] }],
        generationConfig: { responseMimeType: 'application/json' },
      });
      assert.ok(!JSON.stringify(request.headers).includes('k4'));
      assert.ok(!request.path.includes('k1'));
    }, configOf('google'));
    for (const env of [{ GOOGLE_API_KEY: 'k4' }, { LAWCHECK_REVIEWER_ENDPOINT: undefined }]) {
      await withR(async (r) => {
        write(r, F_PATH, F);
        const result = await run(r, fake, ['--review', '--base', 'main'], { env });
        assert.ok(unready(result.stdout), result.stdout);
        assert.equal(result.code, 2);
      }, configOf('google'));
    }
    assert.equal(fake.requests.length, 1);
  }, speaking(http, (request) => (request.index === 0 ? googleSplit(request) : google(defaultAnswer(request.prompt)))));
});

function googleSplit(request: Recorded): Reply {
  const answer = defaultAnswer(request.prompt);
  const cut = answer.indexOf('neither') + 3;
  return google(answer.slice(0, cut), answer.slice(cut));
}

test('test 402: ollama', async () => {
  const http = HTTP[2]!;
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F);
      const result = await run(r, fake, ['--review', '--base', 'main'], { env: { LAWCHECK_REVIEWER_ENDPOINT: `${fake.base}/`, LAWCHECK_REVIEWER_KEY: 'k1', OPENAI_API_KEY: 'k2', ANTHROPIC_API_KEY: 'k3', GOOGLE_API_KEY: 'k4' } });
      assert.equal(result.stdout, SECOND);
      assert.equal(result.code, 1);
      const request = fake.requests[0]!;
      assert.equal(request.path, '/api/chat');
      assert.deepEqual(request.json, { model: 'test-model', messages: [{ role: 'user', content: PROMPT_F }], stream: false, format: 'json', options: { temperature: 0 } });
      const headers = JSON.stringify(request.headers);
      for (const key of ['k1', 'k2', 'k3', 'k4']) assert.ok(!headers.includes(key), key);
      assert.equal(request.headers.authorization, undefined);
    }, configOf('ollama'));
    await withR(async (r) => {
      write(r, F_PATH, F);
      const result = await run(r, fake, ['--review', '--base', 'main'], { env: { LAWCHECK_REVIEWER_ENDPOINT: 'ftp://127.0.0.1/' } });
      assert.ok(unready(result.stdout), result.stdout);
      assert.equal(result.code, 2);
    }, configOf('ollama'));
    assert.equal(fake.requests.length, 1);
  }, speaking(http, (request) => ollama(defaultAnswer(request.prompt))));
  await withFake(
    async (fake) => {
      await withR(async (r) => {
        write(r, F_PATH, F);
        const result = await run(r, fake, ['--review', '--base', 'main'], { env: http.env(fake) });
        assert.equal(result.code, 2);
        assert.ok(errorLine(result.stdout, UNREACHABLE)?.endsWith("HTTP 404 Not Found: model 'test-model' not found"), result.stdout);
      }, configOf('ollama'));
    },
    () => ({ status: 404, body: `{"error":"model 'test-model' not found"}` }),
  );
});

const SERVICES = {
  anthropic: { reply: anthropic, sent: (json: any) => json.temperature },
  openai: { reply: openai, sent: (json: any) => json.temperature },
  google: { reply: google, sent: (json: any) => json.generationConfig.temperature },
  'openai-compatible': { reply: openai, sent: (json: any) => json.temperature },
  ollama: { reply: ollama, sent: (json: any) => json.options.temperature },
};
type Service = keyof typeof SERVICES;
const answering = (service: Service) => (request: Recorded): Reply => SERVICES[service].reply(defaultAnswer(request.prompt));
const reached = (service: Service, fake: Fake, extra: NodeJS.ProcessEnv = {}) => ({ env: { LAWCHECK_REVIEWER_ENDPOINT: service === 'ollama' ? fake.base : fake.url, LAWCHECK_REVIEWER_KEY: 'k1', ...extra } });
const REVIEW = ['--review', '--base', 'main'];

test('test 2480: a request carries a temperature only when one is set, and ollama gets 0 without the setting', async () => {
  // try keeps no answer, so one repository serves every service and every setting.
  await withR(async (r) => {
    write(r, F_PATH, F);
    for (const service of Object.keys(SERVICES) as Service[]) {
      await withFake(async (fake) => {
        const sent = async (extra: string, env: NodeJS.ProcessEnv = {}) => {
          configOf(service, extra).onMain(r);
          const result = await lawcheck(r, ['try', 'clear-errors', F_PATH, '--json'], reached(service, fake, env).env);
          assert.equal((JSON.parse(result.stdout) as { runs: { verdict: string }[] }).runs[0]!.verdict, 'fail', `${service}: ${result.stdout}`);
          const { json, body } = fake.requests.at(-1)!;
          return { value: SERVICES[service].sent(json), named: body.includes('"temperature"') };
        };
        assert.deepEqual(await sent(''), service === 'ollama' ? { value: 0, named: true } : { value: undefined, named: false }, service);
        assert.deepEqual(await sent('  temperature: 1\n'), { value: 1, named: true }, service);
        assert.deepEqual(await sent('', { LAWCHECK_REVIEWER_TEMPERATURE: '1' }), { value: 1, named: true }, service);
        assert.equal(fake.requests.length, 3, service);
      }, answering(service));
    }
  });
});

test('test 2481: a service that refuses the temperature the user set is answered with the setting to take out, and another refusal is not', async () => {
  const AGAIN = 'then run the same command again; what was answered is kept, so it asks only the rest';
  const says = { anthropic: 'temperature is deprecated for this model.', openai: "Unsupported value: 'temperature' does not support 0 with this model. Only the default (1) value is supported." };
  for (const service of ['anthropic', 'openai'] as const) {
    await withFake(async (fake) => {
      await withR(async (r) => {
        write(r, F_PATH, F);
        const inFile = await run(r, fake, REVIEW, reached(service, fake));
        assert.equal(inFile.code, 2);
        assert.equal(errorLine(inFile.stdout, UNREACHABLE), `${UNREACHABLE}clear-errors: HTTP 400 Bad Request: ${says[service]}`);
        assert.equal(errorLine(inFile.stdout, 'next: '), `next: ask the user to take reviewer.temperature in .lawcheck/config.yaml out, so that the model runs at its own temperature, ${AGAIN}`);
        const inVariable = await run(r, fake, REVIEW, reached(service, fake, { LAWCHECK_REVIEWER_TEMPERATURE: '0' }));
        assert.equal(errorLine(inVariable.stdout, 'next: '), `next: unset LAWCHECK_REVIEWER_TEMPERATURE, so that the model runs at its own temperature, ${AGAIN}`);
      }, configOf(service, '  temperature: 0\n'));
    }, answering(service));
  }
  const refusing = async (message: string, extra: string) => {
    let next: string | undefined;
    await withFake(async (fake) => {
      await withR(async (r) => {
        write(r, F_PATH, F);
        next = errorLine((await run(r, fake, REVIEW, reached('openai', fake))).stdout, 'next: ');
      }, configOf('openai', extra));
    }, () => ({ status: 400, body: JSON.stringify({ error: { message } }) }));
    return next;
  };
  const theirs = `next: the reply above is the provider's own; when it does not say what to change, ask the user, ${AGAIN}`;
  assert.equal(await refusing('the prompt is too long', '  temperature: 1\n'), theirs);
  assert.equal(await refusing('this server wants a temperature', ''), theirs);
});

test('test 2482: a recorded pass and a kept failure stay valid when the temperature is set, changed or taken out', async () => {
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F);
      const all = ['--review', '--full', '--base', 'main'];
      const asked = async (extra: NodeJS.ProcessEnv) => {
        const before = fake.requests.length;
        const result = await run(r, fake, all, reached('ollama', fake, extra));
        assert.equal(result.code, 1, result.stdout);
        return fake.requests.length - before;
      };
      assert.equal(await asked({ LAWCHECK_REVIEWER_TEMPERATURE: '0' }), 3);
      for (const extra of [{}, { LAWCHECK_REVIEWER_TEMPERATURE: '0.7' }, { LAWCHECK_REVIEWER_TEMPERATURE: '0' }]) assert.equal(await asked(extra), 0);
    }, configOf('ollama'));
  }, answering('ollama'));
});
