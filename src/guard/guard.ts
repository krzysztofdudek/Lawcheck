import { rmSync } from 'node:fs';
import { killTree } from '../adapters/processes/end-program.js';
import { ProcessLists } from '../adapters/processes/process-lists.js';
import { createdIn, inBoth, toEnd } from '../adapters/processes/process-table.js';
import { readGuardLine } from '../protocol/guard-lines.js';
import type { GuardLine } from '../protocol/guard-lines.js';
import { Records } from './records.js';

const INPUT_MS = 500;
// What a program started between the guard's last look at the tool and the tool's end is left alive, so the looks are close together.
const LOOK_MS = 25;

const windows = process.platform === 'win32';
const tool = process.ppid;
const lists = new ProcessLists(process.env);
const records = new Records();
let toolGone = false;
// Once the tool has said it is about to call a program, the list runs until the tool ends, so it is running when a call starts.
let held = false;
let pending = '';
let ended = false;

function take(line: GuardLine): void {
  if (line.about === 'listing') {
    held = true;
    return lists.watch();
  }
  if (line.about === 'alive') return records.sawTool(line.at);
  if (line.about === 'end') return records.takeEnd(line);
  if (line.about === 'folder') return records.takeFolder(line);
  if (line.about === 'runner') return records.takeRunner(line);
  const known = records.groups.size;
  records.takeGroup(line);
  if (line.adding) lists.watch();
  else if (known > 0 && records.groups.size === 0 && !held) lists.stop();
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk: string) => {
  pending += chunk;
  for (let end = pending.indexOf('\n'); end >= 0; end = pending.indexOf('\n')) {
    const line = readGuardLine(pending.slice(0, end));
    pending = pending.slice(end + 1);
    if (line !== null) take(line);
  }
});

function kill(pid: number): void {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // The process has already ended.
  }
}

function toolRuns(): boolean {
  const at = Date.now();
  try {
    process.kill(tool, 0);
  } catch {
    // A signal 0 throws only once the tool is gone, which is what the guard asks here.
    return false;
  }
  records.sawTool(at);
  return true;
}

// Windows may have given a root's id to another process, so the guard never ends a tree or a runner by its id: it ends only what toEnd finds in a list begun after the kill, and takes that list itself when the watcher gives none in time.
async function endWatched(): Promise<void> {
  const { groups, runners } = records;
  // With no call of a program reviewer open, only rule runners are left, which end with the tool in its job and start no program under Node's permission model, so a list could end nothing.
  if (groups.size === 0) return;
  const learned = Date.now();
  const before = lists.latest;
  const fresh = await lists.begunSince(learned);
  // On Windows the tool starts the guard before it calls a program reviewer (startListing), so no process of a group's tree was made before the guard; and none was made before the time the tool took just before it started the group's root, which tells the root from an earlier holder of its id when no earlier list shows the root.
  const floor = createdIn(fresh).get(process.pid);
  const roots = records.roots();
  // The tool gives no time at which it started a runner, so only a runner that both lists show can be told from an earlier holder of its id, and only one made while the tool ran from a later holder.
  const pids = [...roots.pids, ...inBoth(before, fresh, [...runners.keys()], roots.gone)];
  for (const pid of toEnd(before, fresh, { ...roots, pids, floor })) kill(pid);
}

function endAll(): void {
  if (ended) return;
  ended = true;
  if (windows && !toolGone) toolRuns();
  if (!windows) {
    for (const pid of records.runners.keys()) kill(pid);
    for (const pid of records.groups.keys()) killTree(process.env, pid, 'SIGKILL');
  }
  void (windows ? endWatched() : Promise.resolve()).then(() => {
    for (const folder of records.folders) rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
    lists.stop(() => {
      lists.removeShellFolder();
      process.exit(0);
    });
  });
}

process.stdin.on('close', endAll);

// On Windows the guard's input did not close when the tool was killed while claude ran, so the guard also watches the tool itself. The tool's last line, about a program it had just started, may still wait in the input when this finds the tool gone, and Node reads the input only after this returns, so the guard ends the trees after INPUT_MS in which it reads what the input holds.
if (windows) {
  toolRuns();
  const poll = setInterval(() => {
    if (toolRuns()) return;
    clearInterval(poll);
    toolGone = true;
    lists.keepLatest();
    setTimeout(endAll, INPUT_MS);
  }, LOOK_MS);
}
