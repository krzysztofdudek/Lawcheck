import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { D, D_PATH, write } from './helpers.ts';
import { fakeWrites, platformSkip, waitUntil } from '../harness/tool.ts';
import { fakeGit, removeFakeGit } from '../harness/fakes.ts';
import { HOOK_PAST_DEADLINE_MS, HOOK_SIGTERM_AFTER_MS, STOPPED_HOOK_ENDS_MS } from '../numbers.ts';
import { DEADLINES } from '../../plugin/hooks/lib/deadline.mjs';
import { edited, ended, hook, json, nothing, Session, where, WINDOWS, withBenches } from './plugin-bench.ts';
import type { Bench, HookRun } from './plugin-bench.ts';

export type Deadlines = Record<'session-start' | 'prompt' | 'edit' | 'stop', number>;

// A stand-in lawcheck that starts a child, writes both process ids to a file and never answers; with trap, both stay alive on SIGTERM, so only the SIGKILL 2 seconds later ends them.
function hangingLawcheck(bench: Bench, pids: string, trap: boolean): void {
  // A shell wherever one can stand in: the process ids must be written before the hook's deadline, and a new node on a loaded macOS runner took longer than 5 seconds to write them.
  if (!WINDOWS) {
    bench.shell('lawcheck', [...(trap ? ["trap '' TERM"] : []), '/bin/sleep 300 </dev/null >/dev/null 2>&1 &', `echo "$$ $!" > '${pids}'`, 'wait']);
    return;
  }
  const ignore = trap ? "process.on('SIGTERM', () => {}); " : '';
  bench.script('lawcheck', [
    `const c = spawn(process.execPath, ['-e', ${JSON.stringify(`${ignore}setTimeout(() => {}, 300000)`)}], { stdio: 'ignore' });`,
    `writeFileSync(${JSON.stringify(pids)}, process.pid + ' ' + c.pid);`,
    `${ignore}setTimeout(() => {}, 300000);`,
  ]);
}

function within(run: HookRun, seconds: number): void {
  assert.ok(run.ms >= seconds * 1000, `the hook ended after ${run.ms} ms, before its deadline of ${seconds} seconds`);
  assert.ok(run.ms < seconds * 1000 + HOOK_PAST_DEADLINE_MS, `the hook ended after ${run.ms} ms, past its deadline of ${seconds} seconds and ${HOOK_PAST_DEADLINE_MS} ms`);
}

function hangBench(dir: string) {
  const pids = join(dir, 'pids');
  fakeWrites(dir, ['pids']);
  const gone = async () => {
    assert.ok(existsSync(pids), 'the stand-in lawcheck did not start before the deadline');
    const [a, b] = readFileSync(pids, 'utf8').trim().split(' ').map(Number);
    assert.ok(await ended(a!, b!), `${a} ${b}`);
    rmSync(pids);
  };
  return { pids, gone };
}

// docs/plugin.md: the session-start hook, whose lawcheck prime never answers, and the prompt hook, whose git never answers, each end at its own deadline. With deadlines given, the hooks run with them in place of the shipped ones. Each hook has its own bench and sample, so the two deadlines pass at once and not one after the other.
export async function startAndPromptScenario(deadlines: Deadlines | null): Promise<void> {
  const start = deadlines?.['session-start'] ?? DEADLINES['session-start'];
  const prompt = deadlines?.prompt ?? DEADLINES.prompt;
  const options = deadlines === null ? {} : { deadlines };
  const hooks: [event: string, run: (bench: Bench, s: string, dir: string) => Promise<void>][] = [
    ['session-start', async (bench, s, dir) => {
      const { pids, gone } = hangBench(dir);
      hangingLawcheck(bench, pids, false);
      const started = await new Session(bench, s, 's1', { options }).start();
      within(started, start);
      json(started, { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `This repository has a Lawcheck law (.lawcheck/law.yaml), and lawcheck prime did not run: it did not finish within ${start} seconds.\nInstall it with npm i -g lawcheck, then start a new session. Until then, read .lawcheck/law.yaml for the law.` } });
      await gone();
    }],
    ['prompt', async (bench, s, dir) => {
      const calls = join(dir, 'git.log');
      fakeWrites(dir, ['git.log']);
      const env = fakeGit(bench.bin, where('git'), { hang: true, record: { file: calls, variable: 'GIT_OPTIONAL_LOCKS' } });
      const prompted = await new Session(bench, s, 's1', { env, options }).prompt();
      within(prompted, prompt);
      nothing(prompted, 'prompt');
      assert.deepEqual(bench.sessions(), ['s1.json']);
      assert.equal(bench.state().open, false);
      assert.deepEqual(readFileSync(calls, 'utf8').trim().split('\n').map((line) => JSON.parse(line)), [{ words: ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], value: '0' }]);
      removeFakeGit(bench.bin);
    }],
  ];
  await withBenches(hooks);
}

// Test 163: a stand-in lawcheck that never answers, run by the edit hook and by the stop hook to their deadlines, then by an edit hook stopped by SIGTERM. The edit hook's stand-in and its child stay alive on SIGTERM, so it ends only by the SIGKILL that follows. With deadlines given, the first two hooks run with them in place of the shipped ones; the third is the shipped hook, stopped once the stand-in has started, or after a fixed time.
export async function deadlineScenario(deadlines: Deadlines | null, sigterm: 'started' | 'after 2 seconds'): Promise<void> {
  const edit = deadlines?.edit ?? DEADLINES.edit;
  const stop = deadlines?.stop ?? DEADLINES.stop;
  const options = deadlines === null ? {} : { deadlines };
  // Each hook has its own bench and sample, so the deadlines pass at once and not one after the other.
  const hooks: [event: string, run: (bench: Bench, s: string, dir: string) => Promise<void>][] = [
    ['edit', async (bench, s, dir) => {
      write(s, D_PATH, D);
      const { pids, gone } = hangBench(dir);
      hangingLawcheck(bench, pids, true);
      const late = await new Session(bench, s, 's1', { options }).edit(D_PATH);
      within(late, edit);
      json(late, edited(`Lawcheck: lawcheck check ./${D_PATH} did not finish within ${edit} seconds, so the hook stopped it.`));
      await gone();
    }],
    ['stop', async (bench, s, dir) => {
      const { pids, gone } = hangBench(dir);
      hangingLawcheck(bench, pids, false);
      const session = new Session(bench, s, 's1', { options });
      await session.prompt();
      write(s, D_PATH, D);
      const stopped = await session.stop();
      within(stopped, stop);
      json(stopped, { systemMessage: `Lawcheck: the check at the end of the turn did not run: it did not finish within ${stop} seconds.` });
      await gone();
    }],
  ];
  if (platformSkip('a hook stopped by SIGTERM') === null) {
    hooks.push(['an edit stopped by SIGTERM', async (bench, s, dir) => {
      write(s, D_PATH, D);
      const { pids, gone } = hangBench(dir);
      hangingLawcheck(bench, pids, false);
      const session = new Session(bench, s, 's1', { options });
      let sent = 0;
      const term = await hook(bench, 'edit', session.input('edit', { tool_name: 'Write', tool_input: { file_path: join(s, D_PATH) } }), { onStart: (running) => {
        const send = () => {
          sent = Date.now();
          running.kill('SIGTERM');
        };
        if (sigterm === 'after 2 seconds') setTimeout(send, HOOK_SIGTERM_AFTER_MS);
        else void waitUntil(() => existsSync(pids), 'FAKE_STARTED_MS').then((seen) => (seen ? send() : undefined));
      } });
      assert.ok(sent > 0, 'the stand-in lawcheck did not start, so no SIGTERM was sent');
      assert.equal(term.code, 0);
      assert.equal(term.stdout, '');
      assert.ok(term.ms < (sigterm === 'after 2 seconds' ? HOOK_SIGTERM_AFTER_MS : 0) + STOPPED_HOOK_ENDS_MS, String(term.ms));
      await gone();
    }]);
  }
  await withBenches(hooks);
}
