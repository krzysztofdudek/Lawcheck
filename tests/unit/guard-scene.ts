import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ticksAt } from '../../dist/adapters/processes/process-table.js';
import { withCopy } from '../acceptance/helpers.ts';
import type { Copy } from '../acceptance/helpers.ts';

// Windows gives the id of an ended process to a new one only by chance, so here the real guard and the tool's side of its calls run as on Windows, on every system, over lists of processes that the test makes up. The guard ends nothing: each id it would end is written down.
// Node's os module keeps the platform it finds when it is first loaded, and gives a temporary folder that does not exist when that platform is not the real one, so the tool would start no guard. The version of Node decides what has loaded it by then, so it is loaded here before the platform changes.
const AS_WINDOWS = `import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import 'node:os';
Object.defineProperty(process, 'platform', { value: 'win32' });
const at = (name) => new URL(name, import.meta.url);
const tell = (name, text) => writeFileSync(at(name), String(text));
export function watchGuard() {
  const { kill, ppid: tool } = process;
  process.kill = (pid, signal) => {
    if (signal !== 0) return appendFileSync(at('ended.txt'), pid + '\\n');
    const now = Date.now();
    try {
      kill.call(process, pid, 0);
    } catch (error) {
      if (pid === tool) tell('tool gone', '');
      throw error;
    }
    if (pid === tool) tell('looked.txt', now);
    return true;
  };
  const { setInterval: every, setTimeout: after } = globalThis;
  globalThis.setInterval = (look, ms) => every(() => { if (!existsSync(at('hold looks'))) look(); }, ms);
  globalThis.setTimeout = (act, ms) => after(function unheld() { if (existsSync(at('hold end'))) after(unheld, 20); else act(); }, ms);
  globalThis.guardRead = (list) => tell('read.txt', /^turn (\\d+)$/m.exec(list)?.[1] ?? '');
  tell('guard.txt', process.pid);
}
`;

// Prints the lists as the guard's PowerShell does, or one list when it is told to.
const LISTS = `import { existsSync, readFileSync } from 'node:fs';
const at = (name) => new URL(name, import.meta.url);
const rows = () => (existsSync(at('rows.txt')) ? readFileSync(at('rows.txt'), 'utf8') : '');
if (process.argv[2] === 'once') process.stdout.write(rows());
else {
  setInterval(() => {
    if (!existsSync(at('hold lists'))) process.stdout.write([Date.now(), rows(), '--', ''].join('\\n'));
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
process.stdout.write((lifetime.guard.child?.pid ?? 0) + '\\n');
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
    ['const LIST_MS = 10_000;', 'const LIST_MS = 600_000;'],
    ['this.listed = true;', 'this.listed = true; globalThis.guardRead(list);'],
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

// Waits for what a process does, for as long as that process runs: a busy computer makes it late, and only its end makes it fail. A process that hangs meets the time limit of the test run.
async function until(done: () => boolean, running: () => boolean, failure: string): Promise<void> {
  while (!done()) {
    if (!running()) {
      assert.ok(done(), failure);
      return;
    }
    await new Promise((next) => setTimeout(next, 20));
  }
}

class Scene {
  private readonly said: string[] = [];
  private readonly gone: Promise<unknown>;
  private readonly dir: string;
  private readonly child: ChildProcess;
  private guard = 0;
  private turn = 0;
  private toolRuns = true;
  private guardSeenDead = false;
  private last = Date.now();

  constructor(dir: string, child: ChildProcess) {
    this.dir = dir;
    this.child = child;
    this.gone = new Promise((done) => child.on('close', done));
    void this.gone.then(() => (this.toolRuns = false));
    child.stdout!.setEncoding('utf8').on('data', (text: string) => this.said.push(...text.split('\n').filter(Boolean)));
  }

  private file(name: string): string {
    return join(this.dir, name);
  }

  private read(name: string): string {
    return existsSync(this.file(name)) ? readFileSync(this.file(name), 'utf8') : '';
  }

  private guardRuns(): boolean {
    this.guardSeenDead ||= this.guard === 0 || !runs(this.guard);
    return !this.guardSeenDead;
  }

  private untilGuard(done: () => boolean, failure: string): Promise<void> {
    return until(done, () => this.guardRuns(), failure);
  }

  // The tool says the id of the guard it started, and the guard says that it runs.
  async starts(): Promise<void> {
    await until(() => this.said.length > 0, () => this.toolRuns, 'the tool ended before it started its guard');
    this.guard = Number(this.said[0]);
    assert.notEqual(this.guard, 0, 'the tool started no guard');
    await this.untilGuard(() => this.read('guard.txt') !== '', 'the guard did not start');
  }

  async tool(what: string, pid: number, started = 0): Promise<number> {
    const before = this.said.length;
    this.child.stdin!.write(`${what} ${pid} ${started}\n`);
    await until(() => this.said.length > before, () => this.toolRuns, `the tool did not answer ${what}`);
    return Number(this.said.at(-1));
  }

  // A process made now, and after every process made before it.
  made(pid: number, parent: number): Row {
    this.last = Math.max(Date.now(), this.last + 1);
    return { pid, parent, at: this.last };
  }

  // Ends once the guard has read a list that shows these processes, and has seen the tool run after they were made, unless its looks are held or the tool is gone.
  async lists(rows: Row[]): Promise<void> {
    const turn = String(++this.turn);
    const own = { pid: this.guard, parent: ELSEWHERE, at: 0 };
    writeFileSync(this.file('rows.part'), [`turn ${turn}`, ...[own, ...rows].map(({ pid, parent, at }) => `${pid} ${parent} ${ticksAt(at)}`)].join('\n'));
    renameSync(this.file('rows.part'), this.file('rows.txt'));
    rmSync(this.file('hold lists'), { force: true });
    await this.untilGuard(() => this.read('read.txt') === turn, 'the guard took no list of these processes');
    if (this.toolRuns && !existsSync(this.file('hold looks'))) await this.guardLooks();
  }

  // The guard takes the time of a look just before the look itself, so only a look after one that is late enough surely has a later time.
  private async guardLooks(): Promise<void> {
    const looked = () => Number(this.read('looked.txt'));
    await this.untilGuard(() => looked() > this.last, 'the guard did not look at the tool');
    const late = looked();
    await this.untilGuard(() => looked() > late, 'the guard did not look at the tool again');
  }

  holdLists(): void {
    writeFileSync(this.file('hold lists'), '');
  }

  // From now on the guard looks at the tool only once ended() is called, as when its next look has not come yet.
  holdLooks(): void {
    writeFileSync(this.file('hold looks'), '');
  }

  // The guard ends what the tool left only once ended() is called, so the test can first say what its lists show after the kill.
  async killTool(): Promise<void> {
    writeFileSync(this.file('hold end'), '');
    this.child.kill('SIGKILL');
    await this.gone;
  }

  // The guard keeps the last list it read before it finds the tool gone, so a list that comes after this is not that one.
  async guardFindsToolGone(): Promise<void> {
    await this.untilGuard(() => existsSync(this.file('tool gone')), 'the guard did not find the tool gone');
  }

  // The ids the guard ends, once it has ended itself.
  async ended(): Promise<number[]> {
    await this.guardEnds();
    return this.read('ended.txt').split('\n').filter(Boolean).map(Number).sort((a, b) => a - b);
  }

  private async guardEnds(): Promise<void> {
    for (const held of ['hold looks', 'hold lists', 'hold end']) rmSync(this.file(held), { force: true });
    while (this.guardRuns()) await new Promise((next) => setTimeout(next, 20));
  }

  async close(): Promise<void> {
    await this.killTool();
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
      await scene.starts();
      await body(scene);
    } finally {
      await scene.close();
    }
  });
}
