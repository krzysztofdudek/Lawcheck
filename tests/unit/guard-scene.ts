import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ticksAt } from '../../dist/adapters/processes/process-table.js';
import { withCopy } from '../acceptance/helpers.ts';
import type { Copy } from '../acceptance/helpers.ts';
import { GUARD_ENDS_MS, waitFor } from '../acceptance/reviewer-bench.ts';

// Windows gives the id of an ended process to a new one only by chance, so here the real guard and the tool's side of its calls run as on Windows, on every system, over lists of processes that the test makes up. The guard ends nothing: each id it would end is written down.
const AS_WINDOWS = `import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
Object.defineProperty(process, 'platform', { value: 'win32' });
const at = (name) => new URL(name, import.meta.url);
export function watchGuard() {
  const { kill, ppid: tool } = process;
  process.kill = (pid, signal) => {
    if (signal !== 0) return appendFileSync(at('ended.txt'), pid + '\\n');
    try {
      return kill.call(process, pid, 0);
    } catch (error) {
      if (pid === tool) writeFileSync(at('tool gone'), '');
      throw error;
    }
  };
  const every = globalThis.setInterval;
  globalThis.setInterval = (look, ms) => every(() => { if (!existsSync(at('hold looks'))) look(); }, ms);
  writeFileSync(at('guard.txt'), String(process.pid));
}
`;

// Prints the lists as the guard's PowerShell does, or one list when it is told to.
const LISTS = `import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const at = (name) => new URL(name, import.meta.url);
const rows = () => (existsSync(at('rows.txt')) ? readFileSync(at('rows.txt'), 'utf8') : '0\\n').split('\\n');
if (process.argv[2] === 'once') process.stdout.write(rows().slice(1).join('\\n'));
else {
  let printed = 0;
  setInterval(() => {
    if (existsSync(at('hold lists'))) return;
    const begun = Date.now();
    const [turn, ...list] = rows();
    process.stdout.write([begun, ...list, '--', ''].join('\\n'), () => writeFileSync(at('printed.txt'), turn + ' ' + ++printed));
  }, 50);
}
`;

const TOOL = `import './as-windows.mjs';
import { EventEmitter } from 'node:events';
import { createInterface } from 'node:readline';
const { lifetime } = await import('./dist/thread.js');
const runners = new Map();
const does = {
  start: (pid) => { const started = Date.now(); lifetime.watchGroup(pid, started); return started; },
  told: (pid, started) => lifetime.watchGroup(pid, started),
  ended: (pid, started) => lifetime.programEnded(pid, started),
  runner: (pid) => { runners.set(pid, Object.assign(new EventEmitter(), { pid })); lifetime.watchRunner(runners.get(pid)); },
  'runner-ended': (pid) => runners.get(pid).emit('exit', 1, null),
};
lifetime.startListing();
createInterface({ input: process.stdin }).on('line', (line) => {
  const [what, ...given] = line.split(' ');
  process.stdout.write((does[what](...given.map(Number)) ?? 0) + '\\n');
});
`;

function swapped(file: string, swaps: [string, string][]): void {
  let text = readFileSync(file, 'utf8');
  for (const [from, to] of swaps) {
    assert.ok(text.includes(from), `${file} has no ${from} for this test to replace`);
    text = text.replace(from, () => to);
  }
  writeFileSync(file, text);
}

function plant(copy: Copy): void {
  writeFileSync(join(copy.dir, 'as-windows.mjs'), AS_WINDOWS);
  writeFileSync(join(copy.dir, 'lists.mjs'), LISTS);
  writeFileSync(join(copy.dir, 'tool.mjs'), TOOL);
  const shell = "(powershell(this.env), ['-NoProfile', '-NonInteractive', '-Command', ";
  const lister = `(process.execPath, [${JSON.stringify(join(copy.dir, 'lists.mjs'))}, `;
  swapped(join(copy.dir, 'dist', 'adapters', 'processes', 'process-lists.js'), [
    [`spawn${shell}script]`, `spawn${lister}'on']`],
    [`spawnSync${shell}PROCESS_TABLE]`, `spawnSync${lister}'once']`],
  ]);
  const guard = join(copy.dir, 'dist', 'guard', 'guard.js');
  // On Windows the guard's input did not close when the tool was killed while claude ran, so here its end is not told to the guard.
  swapped(guard, [["process.stdin.on('close', endAll);", '']]);
  writeFileSync(guard, `import { watchGuard } from '../../as-windows.mjs';\nwatchGuard();\n${readFileSync(guard, 'utf8')}`);
}

interface Row {
  pid: number;
  parent: number;
  at: number;
}

class Scene {
  private readonly said: string[] = [];
  private readonly gone: Promise<unknown>;
  private readonly dir: string;
  private readonly child: ChildProcess;
  private turn = 0;
  private guardSeenDead = false;
  private last = Date.now();

  constructor(dir: string, child: ChildProcess) {
    this.dir = dir;
    this.child = child;
    this.gone = new Promise((done) => child.on('exit', done));
    child.stdout!.setEncoding('utf8').on('data', (text: string) => this.said.push(...text.split('\n').filter(Boolean)));
  }

  private file(name: string): string {
    return join(this.dir, name);
  }

  private read(name: string): string {
    return existsSync(this.file(name)) ? readFileSync(this.file(name), 'utf8') : '';
  }

  async tool(what: string, pid: number, started = 0): Promise<number> {
    const before = this.said.length;
    this.child.stdin!.write(`${what} ${pid} ${started}\n`);
    assert.ok(await waitFor(() => this.said.length > before, GUARD_ENDS_MS), `the tool did not answer ${what}`);
    return Number(this.said.at(-1));
  }

  // A process made now, and after every process made before it.
  made(pid: number, parent: number): Row {
    this.last = Math.max(Date.now(), this.last + 1);
    return { pid, parent, at: this.last };
  }

  // Ends once the guard has read a list that shows these processes: a second such list begins only after the first was printed.
  async lists(rows: Row[]): Promise<void> {
    rmSync(this.file('hold lists'), { force: true });
    assert.ok(await waitFor(() => this.read('guard.txt') !== '', GUARD_ENDS_MS), 'the guard did not start');
    const turn = String(++this.turn);
    const own = { pid: Number(this.read('guard.txt')), parent: ELSEWHERE, at: 0 };
    writeFileSync(this.file('rows.part'), [turn, ...[own, ...rows].map(({ pid, parent, at }) => `${pid} ${parent} ${ticksAt(at)}`), ''].join('\n'));
    renameSync(this.file('rows.part'), this.file('rows.txt'));
    const shown = new Set<string>();
    const read = () => {
      const [of, count] = this.read('printed.txt').split(' ');
      if (of === turn && count !== undefined) shown.add(count);
      return shown.size >= 2;
    };
    assert.ok(await waitFor(read, GUARD_ENDS_MS), 'the guard took no list of these processes');
  }

  holdLists(): void {
    writeFileSync(this.file('hold lists'), '');
  }

  // From now on the guard looks at the tool only once ended() is called, as when its next look has not come yet.
  holdLooks(): void {
    writeFileSync(this.file('hold looks'), '');
  }

  async killTool(): Promise<void> {
    this.child.kill('SIGKILL');
    await this.gone;
  }

  // The guard keeps the last list it read before it finds the tool gone, so a list that comes after this is not that one.
  async guardFindsToolGone(): Promise<void> {
    assert.ok(await waitFor(() => existsSync(this.file('tool gone')), GUARD_ENDS_MS), 'the guard did not find the tool gone');
  }

  // The ids the guard ends, once it has ended itself.
  async ended(): Promise<number[]> {
    rmSync(this.file('hold looks'), { force: true });
    assert.ok(await this.guardEnds(), 'the guard is still running');
    return this.read('ended.txt').split('\n').filter(Boolean).map(Number).sort((a, b) => a - b);
  }

  private async guardEnds(): Promise<boolean> {
    if (this.guardSeenDead) return true;
    const guard = Number(this.read('guard.txt'));
    this.guardSeenDead = await waitFor(() => guard === 0 || !runs(guard), GUARD_ENDS_MS);
    return this.guardSeenDead;
  }

  async close(): Promise<void> {
    await this.killTool();
    for (const held of ['hold looks', 'hold lists']) rmSync(this.file(held), { force: true });
    await this.guardEnds();
  }
}

const ELSEWHERE = 4;

function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function withScene(body: (scene: Scene) => Promise<void>): Promise<void> {
  await withCopy(async (copy) => {
    plant(copy);
    const child = spawn(process.execPath, [join(copy.dir, 'tool.mjs')], { cwd: copy.dir, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
    const scene = new Scene(copy.dir, child);
    try {
      await body(scene);
    } finally {
      await scene.close();
    }
  });
}
