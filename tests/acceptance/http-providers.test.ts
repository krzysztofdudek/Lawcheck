import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultAnswer, google, ollama, openai, withFake } from './fake-reviewer.ts';
import type { Recorded, Reply } from './fake-reviewer.ts';
import { F, F_PATH, PROMPT_F, run, SECOND, withR, write } from './helpers.ts';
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
      assert.deepEqual(Object.keys(request.json), ['model', 'messages', 'temperature', 'response_format']);
      assert.equal(request.json.model, 'test-model');
      assert.equal(request.json.temperature, 0);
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
        generationConfig: { temperature: 0, responseMimeType: 'application/json' },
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
