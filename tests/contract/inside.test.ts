import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { append, F_PATH, F_PRIME, GIT_ENV, inTemp, newRepository, NO_CONSOLE, pathWith, programDir, setRule, withR, withSample, write } from '../acceptance/helpers.ts';
import { defaultResponder, withFake } from '../acceptance/fake-reviewer.ts';
import type { Reply } from '../acceptance/fake-reviewer.ts';
import { INSIDE_FILES, runInside, runsInside, STARTED_VARIABLE } from '../harness/inside.ts';
import { expectBroken, platformSkip, ROOT, testFolder } from '../harness/tool.ts';
import type { ToolOptions } from '../harness/tool.ts';
import { Streams } from '../harness/streams.ts';
import { later } from '../harness/time.ts';

const [LISTED] = INSIDE_FILES;

test('test 1608: a run stays inside only in a file of the list, only when it asks for nothing a program alone has, and never with --started', () => {
  const before = process.env[STARTED_VARIABLE];
  try {
    delete process.env[STARTED_VARIABLE];
    const only: ToolOptions[] = [{ node: ['--max-old-space-size=100'] }, { cli: 'dist/cli.js' }, { limits: {} }, { stdin: '' }, { env: { NODE_OPTIONS: '--no-warnings' } }];
    for (const options of only) assert.equal(runsInside(LISTED!, options), false, JSON.stringify(options));
    const either: ToolOptions[] = [{}, { node: [], env: { LAWCHECK_BASE: 'main' }, stderr: 'x', budget: 'RUN_BUDGET_MS' }];
    for (const options of either) assert.equal(runsInside(LISTED!, options), true, JSON.stringify(options));
    assert.equal(runsInside('tests/acceptance/cli.test.ts', {}), false);
    process.env[STARTED_VARIABLE] = '1';
    assert.equal(runsInside(LISTED!, {}), false);
  } finally {
    if (before === undefined) delete process.env[STARTED_VARIABLE];
    else process.env[STARTED_VARIABLE] = before;
  }
  assert.deepEqual(INSIDE_FILES, [...new Set(INSIDE_FILES)].sort());
  assert.deepEqual(INSIDE_FILES.filter((file) => !existsSync(join(ROOT, file))), []);
});

test('test 1609: tests/run.ts runs a listed file with no program of the tool, and with --started starts one for each run, and says how many', () => {
  const env: NodeJS.ProcessEnv = { ...process.env, LAWCHECK_RECORD: '', LAWCHECK_ONLY: '' };
  delete env.NODE_TEST_CONTEXT;
  delete env[STARTED_VARIABLE];
  const ran = (...extra: string[]): string => {
    const run = spawnSync(process.execPath, [join(ROOT, 'tests', 'run.ts'), 'commit', 'test 102', ...extra], { cwd: ROOT, encoding: 'utf8', env });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /1 tests: 1 passed/);
    return run.stdout;
  };
  const inside = ran();
  assert.match(inside, /the tool 0, git [1-9]/);
  assert.doesNotMatch(inside, /^every run of the tool/m);
  const started = ran('--started');
  assert.match(started, /the tool 2, git/);
  assert.match(started, /^every run of the tool is the started program$/m);
});

test('test 1610: a run inside keeps the checks of a run: standard error, the repository, the temporary folder and the budget', async () => {
  await withSample(async (s) => {
    setRule(s, 'no-console', NO_CONSOLE.replace('export function check(', "console.log('from the rule');\nexport function check("));
    append(s, 'src/core/price.ts', 'export const more = 1;\n');
    const broken = await expectBroken('harness-4', () => runInside(s, ['check', '--base', 'main'], GIT_ENV));
    assert.match(broken.message, /from the rule/);
    assert.equal((await runInside(s, ['check', '--base', 'main'], GIT_ENV, { stderr: /^from the rule\n/ })).code, 1);
  });
  let meanwhile = () => {};
  await withFake(
    async (fake) => {
      await withR(async (r) => {
        let texts = 0;
        // A file that passed is not asked about again, so each review gets a text of its own.
        const review = (options: ToolOptions = {}) => {
          write(r, F_PATH, `${F_PRIME}// ${texts++}\n`);
          return runInside(r, ['check', '--review', '--base', 'main'], GIT_ENV, { ...options, env: { LAWCHECK_REVIEWER_ENDPOINT: fake.url } });
        };
        meanwhile = () => write(r, 'beside.txt', 'x\n');
        assert.match((await expectBroken('harness-7', () => review())).message, /beside\.txt/);
        meanwhile = () => writeFileSync(join(tmpdir(), 'left.txt'), 'x\n');
        assert.match((await expectBroken('harness-8', () => review())).message, /left left\.txt in its temporary directory/);
        meanwhile = () => process.emitWarning('said by Node');
        assert.match((await expectBroken('harness-4', () => review())).message, /Warning: said by Node/);
        // Refused once the run was given up, so nothing of it goes on for longer.
        const refused = Promise.withResolvers<Reply>();
        fake.respond = () => refused.promise;
        assert.match((await expectBroken('harness-6', () => review({ budget: 'LEFTOVER_GRACE_MS' }))).message, /did not end within its budget of 2000 ms/);
        refused.resolve({ status: 401, body: '{}' });
      });
    },
    (request, fake) => {
      meanwhile();
      return defaultResponder(request, fake);
    },
  );
});

test('test 1700: a run inside answers internal at once for an error nothing catches, thrown in a callback or by a promise nobody waits for', async () => {
  const listening = () => [process.rawListeners('uncaughtException'), process.rawListeners('unhandledRejection')];
  const before = listening();
  const crashes = {
    'thrown in a callback': () => void later(() => {
      throw new Error('thrown in a callback');
    }),
    'nobody waits for it': () => void Promise.reject(new Error('nobody waits for it')),
    'rejected with the reason "no error"': () => void Promise.reject('no error'),
  };
  for (const [text, crash] of Object.entries(crashes)) {
    const held = Promise.withResolvers<Reply>();
    await withFake(
      async (fake) => {
        await withR(async (r) => {
          write(r, F_PATH, F_PRIME);
          const run = await runInside(r, ['check', '--review', '--base', 'main'], GIT_ENV, { env: { LAWCHECK_REVIEWER_ENDPOINT: fake.url }, internal: true, stderr: /reviewer call/ });
          assert.equal(run.code, 2, run.stdout);
          assert.match(run.stdout, new RegExp(`^error\\[internal\\] .*${text}`, 'm'));
        });
        held.resolve({ status: 401, body: '{}' });
      },
      () => {
        crash();
        return held.promise;
      },
    );
  }
  await withR(async (r) => {
    // This run ends within one turn, so the error comes when its result is already made.
    later(() => {
      throw new Error('thrown beside the result');
    });
    assert.match((await runInside(r, ['--version'], GIT_ENV, { internal: true })).stdout, /^error\[internal\]  thrown beside the result$/m);
  });
  assert.deepEqual(listening(), before);
});

test('test 1702: a run inside that crashes while a rule works ends its runner, the run after it holds nothing of it, and a crash no test expects shows its stack', async () => {
  await withSample(async (s) => {
    const args = ['check', '--base', 'main'];
    append(s, 'src/core/price.ts', 'export const more = 1;\n');
    const sound = (await runInside(s, args, GIT_ENV)).stdout;
    // The crash comes when the rule prints, so its runner is alive then.
    const crashing = (options: ToolOptions) => {
      setRule(s, 'no-console', NO_CONSOLE.replace('export function check(', "console.log('working');\nwhile (true);\nexport function check("));
      const write = Streams.prototype.take;
      Streams.prototype.take = function take(name, chunk) {
        write.call(this, name, chunk);
        if (String(chunk).includes('working')) later(() => {
          throw new Error('while a rule works');
        });
      };
      return runInside(s, args, GIT_ENV, { ...options, stderr: /^working\n$/ }).finally(() => {
        Streams.prototype.take = write;
      });
    };
    assert.match((await crashing({ internal: true })).stdout, /^error\[internal\]  while a rule works$/m);
    setRule(s, 'no-console', NO_CONSOLE);
    assert.equal((await runInside(s, args, GIT_ENV)).stdout, sound);
    assert.match((await expectBroken('harness-5', () => crashing({}))).message, /nothing caught: Error: while a rule works\n +at .*inside\.test\.ts/);
  });
});

test('test 1712: a folder a test makes while a run inside goes on lies outside the temporary folder of the run', async () => {
  const beside: string[] = [];
  await withFake(
    async (fake) => {
      await withR(async (r) => {
        write(r, F_PATH, F_PRIME);
        assert.equal((await runInside(r, ['check', '--review', '--base', 'main'], GIT_ENV, { env: { LAWCHECK_REVIEWER_ENDPOINT: fake.url } })).code, 0);
      });
    },
    (request, fake) => {
      const made = testFolder();
      beside.push(dirname(made.dir), tmpdir());
      made.remove();
      return defaultResponder(request, fake);
    },
  );
  assert.equal(beside.length, 2);
  assert.notEqual(beside[0], beside[1]);
});

test('test 1713: a run inside reaches the fake provider of the test and no other server', async () => {
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F_PRIME);
      const review = (endpoint: string) => runInside(r, ['check', '--review', '--base', 'main'], GIT_ENV, { env: { LAWCHECK_REVIEWER_ENDPOINT: endpoint, LAWCHECK_REVIEWER_KEY: 'sk-test-1713' } });
      await assert.rejects(review('http://192.0.2.1:9/v1'), /asked for http:\/\/192\.0\.2\.1:9, which is no server of the test/);
      assert.equal((await review('http://127.0.0.1:1/v1')).code, 2);
      assert.equal(fake.requests.length, 0);
      assert.equal((await review(fake.url)).code, 0);
      assert.ok(fake.requests.length > 0);
      // A run given up can still ask after its end, so the fence stays up between the runs.
      await assert.rejects(fetch('http://192.0.2.1:9/v1'), (error: Error) => (error.cause as { code?: string }).code === 'ECONNREFUSED');
    });
  });
  const other = spawn(process.execPath, ['-e', "require('node:http').createServer((q, s) => { console.log('asked'); s.end(); }).listen(0, '127.0.0.1', function () { console.log(this.address().port); })"], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    let said = '';
    other.stdout.on('data', (chunk: Buffer) => (said += chunk));
    await once(other.stdout, 'data');
    await withR(async (r) => {
      write(r, F_PATH, F_PRIME);
      const run = await runInside(r, ['check', '--review', '--base', 'main'], GIT_ENV, { env: { LAWCHECK_REVIEWER_ENDPOINT: `http://127.0.0.1:${said.trim()}/v1`, LAWCHECK_REVIEWER_KEY: 'sk-test-1713' } });
      assert.match(run.stdout, /ECONNREFUSED/);
    });
    assert.match(said, /^\d+\n$/);
  } finally {
    other.kill();
  }
});

test('test 1611: a process that a run inside leaves alive fails it', async () => {
  if (platformSkip('the whole test') !== null) return;
  await inTemp(async (dir) => {
    const repo = newRepository(dir);
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'git'), `#!/bin/sh\n(cd / && exec sleep 25) >/dev/null 2>&1 </dev/null &\nexec '${join(programDir('git'), 'git')}' "$@"\n`);
    chmodSync(join(bin, 'git'), 0o755);
    const broken = await expectBroken('harness-6', () => runInside(repo, ['init'], GIT_ENV, { env: { PATH: pathWith(bin) } }));
    assert.match(broken.message, /alive .* after the run ended: \d+ \(sleep 25\)/);
  });
});

test('test 1605: runs inside that are asked for at once take turns, each with a temporary folder of its own, and leave the environment of the process as it was', async () => {
  const before = { ...process.env };
  await inTemp(async (dir) => {
    const repos = ['a', 'b'].map((name) => newRepository(join(dir, name)));
    const runs = await Promise.all(repos.map((repo) => runInside(repo, ['init'], GIT_ENV)));
    assert.deepEqual(runs.map((run) => run.code), [0, 0]);
    assert.deepEqual(repos.map((repo) => readFileSync(join(repo, '.lawcheck', 'law.yaml'), 'utf8') !== ''), [true, true]);
    const seen: string[] = [];
    await withFake(
      async (fake) => {
        const review = () => withR(async (r) => {
          write(r, F_PATH, F_PRIME);
          return runInside(r, ['check', '--review', '--base', 'main'], GIT_ENV, { env: { LAWCHECK_REVIEWER_ENDPOINT: fake.url } });
        });
        assert.deepEqual((await Promise.all([review(), review()])).map((run) => run.code), [0, 0]);
      },
      (request, fake) => {
        seen.push(tmpdir());
        return defaultResponder(request, fake);
      },
    );
    assert.equal(new Set(seen).size, 2, seen.join(', '));
    assert.ok(!seen.includes(before.TMPDIR ?? '/tmp'), seen.join(', '));
  });
  assert.deepEqual({ ...process.env }, before);
});
