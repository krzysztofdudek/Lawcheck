import childProcess from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { lateBy, looked } from '../harness/time.ts';

const [platform, limit, stop, pidFile, ...words] = process.argv.slice(2);
Object.defineProperty(process, 'platform', { value: platform });

const kill = process.kill.bind(process);
const ended = [];
let started = 0;
const spawnSync = childProcess.spawnSync;
childProcess.spawnSync = (program, args, options) => {
  if (!program.endsWith('taskkill.exe')) return spawnSync(program, args, options);
  const id = Number(args[1]);
  ended.push(id);
  if (id !== started) return { status: 128 };
  try {
    kill(id, 'SIGKILL');
  } catch {
    return { status: 128 };
  }
  return { status: 0 };
};
process.kill = (id, signal) => {
  if (id < 0) ended.push(-id);
  return kill(id, signal);
};
syncBuiltinESMExports();

const LOOK_MS = 10_000;
function runs(id) {
  try {
    kill(id, 0);
    return true;
  } catch {
    return false;
  }
}

const { call, killCurrent } = await import('../../plugin/hooks/lib/call.mjs');
const run = { deadline: { left: () => Number(limit) }, child: null };
const done = call(words, process.cwd(), run);
started = run.child;
if (stop === 'signal') {
  if (!(await looked(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8') !== '', LOOK_MS))) throw new Error('the program did not write its id');
  if (!(await looked(() => !runs(started), LOOK_MS))) throw new Error('the program did not end');
  await lateBy(200);
  killCurrent(run);
}
const { timedOut } = await done;
process.stdout.write(JSON.stringify({ ended: ended.map((id) => (id === started ? 'program' : id)), timedOut }));
