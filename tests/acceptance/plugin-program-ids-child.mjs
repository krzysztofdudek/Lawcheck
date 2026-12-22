import childProcess from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';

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

const { call, killCurrent } = await import('../../plugin/hooks/lib/call.mjs');
const run = { deadline: { left: () => Number(limit) }, child: null };
const done = call(words, process.cwd(), run);
started = run.child;
if (stop === 'signal') {
  while (!existsSync(pidFile) || !readFileSync(pidFile, 'utf8')) await sleep(20);
  for (;;) {
    try {
      kill(started, 0);
    } catch {
      break;
    }
    await sleep(20);
  }
  await sleep(200);
  killCurrent(run);
}
const { timedOut } = await done;
process.stdout.write(JSON.stringify({ ended: ended.map((id) => (id === started ? 'program' : id)), timedOut }));
