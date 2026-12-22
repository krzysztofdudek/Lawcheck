import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lawcheck, makeR, makeSample, write } from './helpers.ts';
import { hook, json, Session, withBench } from './plugin-bench.ts';
import { started } from './plugin-shared.ts';

test('R-155: the message about no reviewer names the docs command of the runner the repository sets', async () => {
  await withBench(async (bench, dir) => {
    bench.runner('pnpm', 2);
    const r = makeR(dir);
    write(r, '.lawcheck/config.yaml', 'runner: pnpm\n');
    const run = await new Session(bench, r).start();
    assert.equal(run.code, 0, run.stderr);
    assert.equal(run.json?.systemMessage, "Lawcheck: this repository has a reviewer rule, and .lawcheck/config.yaml sets no reviewer, so a plain pnpm exec lawcheck check and CI fail on every file a reviewer rule judges. Setting reviewer.provider and reviewer.model there is the user's decision; pnpm exec lawcheck docs providers lists the choices.");
  });
});

test('test 178: a failure of the hook itself', async () => {
  await withBench(async (bench, dir) => {
    for (const [event, input] of [['session-start', 'not json'], ['nope', JSON.stringify({ session_id: 's1', cwd: dir })], ['stop', JSON.stringify({ session_id: 's1', cwd: dir, hook_event_name: 'Stop' })]] as const) {
      const run = await hook(bench, event, input, { expect: { stderr: /^Lawcheck plugin: [^\n]+\n$/ } });
      assert.equal(run.stdout, '', event);
      assert.match(run.stderr, /^Lawcheck plugin: /, event);
      assert.equal(run.code, 1, event);
    }
  });
});

test('S6-8: a byte-order mark before the runner line, and the hook and the tool read the same runner', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    bench.runner('npx', 2);
    write(s, '.lawcheck/config.yaml', '\ufeffrunner: npx\n');
    const prime = (await lawcheck(s, ['prime'])).stdout.replace(/\n$/, '');
    assert.ok(prime.split('\n')[0]!.endsWith(' Start it here as: npx --no-install lawcheck'), prime.split('\n')[0]);
    json(await new Session(bench, s).start(), started(prime));
    assert.deepEqual(bench.runners().map((r) => r.runner), ['npx']);
  });
});
