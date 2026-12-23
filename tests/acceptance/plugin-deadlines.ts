import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { atOnce, makeSample } from './helpers.ts';
import { fakeWrites, platformSkip, waitUntil } from '../harness/tool.ts';
import { HOOK_PAST_DEADLINE_MS, HOOK_SIGTERM_AFTER_MS, STOPPED_HOOK_ENDS_MS } from '../numbers.ts';
import { DEADLINE } from '../../plugin/hooks/lib/deadline.mjs';
import { ended, json, Session, WINDOWS, withBench } from './plugin-bench.ts';
import type { Bench, HookRun } from './plugin-bench.ts';
import { started } from './plugin-shared.ts';
import { lateBy } from '../harness/time.ts';

// A stand-in lawcheck that starts a child, writes both process ids to a file and never answers; with trap, both stay alive on SIGTERM, so only the SIGKILL 2 seconds later ends them.
function hangingLawcheck(bench: Bench, pids: string, trap: boolean): void {
  // A shell wherever one can stand in: the process ids must be written before the hook's deadline, and a new node on a loaded macOS runner took longer than 5 seconds to write them.
  if (!WINDOWS) {
    bench.shell('lawcheck', [...(trap ? ["trap '' TERM"] : []), '/bin/sleep 300 </dev/null >/dev/null 2>&1 &', `echo "$$ $!" > '${pids}.part'`, `/bin/mv '${pids}.part' '${pids}'`, 'wait']);
    return;
  }
  const ignore = trap ? "process.on('SIGTERM', () => {}); " : '';
  bench.script('lawcheck', [
    `const c = spawn(process.execPath, ['-e', ${JSON.stringify(`${ignore}setTimeout(() => {}, 300000)`)}], { stdio: 'ignore' });`,
    `writeFileSync(${JSON.stringify(`${pids}.part`)}, process.pid + ' ' + c.pid);`,
    `renameSync(${JSON.stringify(`${pids}.part`)}, ${JSON.stringify(pids)});`,
    `${ignore}setTimeout(() => {}, 300000);`,
  ]);
}

function within(run: HookRun, seconds: number): void {
  assert.ok(run.ms >= seconds * 1000, `the hook ended after ${run.ms} ms, before its deadline of ${seconds} seconds`);
  assert.ok(run.ms < seconds * 1000 + HOOK_PAST_DEADLINE_MS, `the hook ended after ${run.ms} ms, past its deadline of ${seconds} seconds and ${HOOK_PAST_DEADLINE_MS} ms`);
}

function hangBench(dir: string) {
  const pids = join(dir, 'pids');
  fakeWrites(dir, ['pids', 'pids.part']);
  const gone = async () => {
    assert.ok(existsSync(pids), 'the stand-in lawcheck did not start before the deadline');
    const [a, b] = readFileSync(pids, 'utf8').trim().split(' ').map(Number);
    assert.ok(await ended(a!, b!), `${a} ${b}`);
    rmSync(pids);
  };
  return { pids, gone };
}

type Part = (parts: { bench: Bench; s: string; pids: string; gone: () => Promise<void> }) => Promise<void>;

// Test 163: a stand-in lawcheck that never answers, run by the hook to its deadline, once ending on SIGTERM and once staying alive on it, so that only the SIGKILL that follows ends it; then a hook stopped by SIGTERM. With a deadline given, the first two run with it in place of the shipped one; the third is the shipped hook, stopped once the stand-in has started, or after a fixed time.
export async function deadlineScenario(deadline: number | null, sigterm: 'started' | 'after 2 seconds'): Promise<void> {
  const seconds = deadline ?? DEADLINE.seconds;
  const options = deadline === null ? {} : { deadline };
  const late = (trap: boolean): Part => async ({ bench, s, pids, gone }) => {
    hangingLawcheck(bench, pids, trap);
    const run = await new Session(bench, s, 's1', { options }).start();
    within(run, seconds);
    json(run, started(`This repository has a Lawcheck law (.lawcheck/law.yaml), and lawcheck prime did not run: it did not finish within ${seconds} seconds.\nInstall it with npm i -g lawcheck, then start a new session. Until then, read .lawcheck/law.yaml for the law.`));
    await gone();
  };
  const parts: [what: string, run: Part][] = [['a lawcheck that ends on SIGTERM', late(false)], ['a lawcheck that stays alive on SIGTERM', late(true)]];
  if (platformSkip('a hook stopped by SIGTERM') === null) parts.push(['a hook stopped by SIGTERM', async ({ bench, s, pids, gone }) => {
    hangingLawcheck(bench, pids, false);
    let sent = 0;
    const run = await new Session(bench, s).start('startup', (running) => {
      const send = () => {
        sent = Date.now();
        running.kill('SIGTERM');
      };
      if (sigterm === 'after 2 seconds') void lateBy(HOOK_SIGTERM_AFTER_MS).then(send);
      else void waitUntil(() => existsSync(pids), 'FAKE_STARTED_MS').then((seen) => (seen ? send() : undefined));
    });
    assert.ok(sent > 0, 'the stand-in lawcheck did not start, so no SIGTERM was sent');
    assert.equal(run.code, 0);
    assert.equal(run.stdout, '');
    assert.ok(run.ms < (sigterm === 'after 2 seconds' ? HOOK_SIGTERM_AFTER_MS : 0) + STOPPED_HOOK_ENDS_MS, String(run.ms));
    await gone();
  }]);
  // Each part has its own bench and sample, so the deadlines pass at once and not one after the other.
  await atOnce(parts, parts.length, ([what]) => what, ([, run]) => withBench(async (bench, dir) => run({ bench, s: makeSample(dir), ...hangBench(dir) })));
}
