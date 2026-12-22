import { killGroup, startProgram } from './programs.mjs';

// After a SIGTERM, or after the program has ended while something it started still holds its output.
const GRACE_MS = 2000;
const WINDOWS = process.platform === 'win32';

const textOf = (chunks) => Buffer.concat(chunks).toString('utf8');

function watch(child, run, done) {
  const { pid } = child;
  if (pid !== undefined) run.child = pid;
  const seen = { out: [], err: [], exited: null, open: 2, timedOut: false, finished: false, timers: [] };
  // Windows may give the id of an ended program to a new process at once, and taskkill /T on it would end that process and what it started.
  const end = (signal) => {
    if (!WINDOWS || seen.exited === null) killGroup(pid, signal);
  };
  const finish = (error) => {
    if (seen.finished) return;
    seen.finished = true;
    for (const timer of seen.timers) clearTimeout(timer);
    if (pid !== undefined) end('SIGKILL');
    if (run.child === pid) run.child = null;
    const { code = null, signal = null } = seen.exited ?? {};
    done({ error, code, signal, stdout: textOf(seen.out), stderr: textOf(seen.err), timedOut: seen.timedOut });
  };
  const closed = () => {
    seen.open--;
    if (seen.open === 0 && seen.exited !== null) finish(null);
  };
  child.on('error', (error) => {
    if (pid === undefined || error.code === 'ENOENT') finish(error);
  });
  child.stdout.on('data', (chunk) => seen.out.push(chunk));
  child.stderr.on('data', (chunk) => seen.err.push(chunk));
  child.stdout.on('close', closed);
  child.stderr.on('close', closed);
  child.on('exit', (code, signal) => {
    seen.exited = { code, signal };
    if (WINDOWS && run.child === pid) run.child = null;
    if (seen.open === 0) finish(null);
    else seen.timers.push(setTimeout(() => finish(null), GRACE_MS));
  });
  const stopLate = () => {
    seen.timedOut = true;
    if (pid === undefined) return;
    end('SIGTERM');
    seen.timers.push(setTimeout(() => end('SIGKILL'), GRACE_MS));
  };
  seen.timers.push(setTimeout(stopLate, run.deadline.left()));
}

export function call(words, root, run) {
  return new Promise((done) => {
    let child;
    try {
      child = startProgram(words, { cwd: root, env: process.env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    } catch (error) {
      done({ error, code: null, signal: null, stdout: '', stderr: '', timedOut: false });
      return;
    }
    watch(child, run, done);
  });
}

export function killCurrent(run) {
  if (run.child !== null) killGroup(run.child, 'SIGKILL');
}
