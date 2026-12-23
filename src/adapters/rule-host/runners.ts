import type { Readable } from 'node:stream';
import type { Lifetime } from '../processes/lifetime.js';
import { forkRunner } from '../processes/runner-program.js';
import type { RunnerProcess } from '../processes/runner-program.js';

// How long a run waits, after its runner has ended, for the runner's pipes to close. No program the tool starts can hold them, because every program but git starts on the worker thread, as the runners do, and git starts on the main thread only while the worker waits for it, so no other program starts while a runner's pipe ends can be inherited; starting another program on the main thread would break this on Windows. A rule starts no program, and the tool closes every handle a runner sends. A program from outside the tool can still hold a pipe, as a runner file put in place of this package's own can leave one; the bound keeps it from holding the run. The late writer of tests/environments/refusal.test.ts, one Node start and 2 seconds, must fit inside the bound, and the tests of a handle sent through the channel tell the bound from an end at once.
const DRAIN_MS = 10_000;

export type Print = (lines: string) => void;

function relay(stream: Readable | null, print: Print): void {
  if (stream === null) return;
  let pending = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk: string) => {
    pending += chunk;
    const end = pending.lastIndexOf('\n');
    if (end < 0) return;
    // A line ends at LF or CRLF, as Windows ends the lines Node and many programs print; a lone CR inside a line stays text, and is escaped.
    print(pending.slice(0, end).split(/\r?\n/).join('\n').replace(/\r$/, ''));
    pending = pending.slice(end + 1);
  });
  stream.on('end', () => {
    if (pending !== '') print(pending.replace(/\r$/, ''));
  });
}

export class Runners {
  private readonly closed = new WeakSet<RunnerProcess>();
  private readonly told = new WeakMap<RunnerProcess, Map<'types' | 'listed', object>>();

  constructor(
    private readonly lifetime: Lifetime,
    private readonly print: Print,
  ) {}

  // A rule that ended a shared runner with anything but findings runs once more alone, and what it prints there is dropped: the user has read it from the first run, as it came.
  start(root: string, quiet: boolean): RunnerProcess {
    const child = forkRunner({ root });
    const print = quiet ? () => undefined : this.print;
    relay(child.stdout, print);
    relay(child.stderr, print);
    this.lifetime.watchRunner(child);
    child.once('close', () => this.closed.add(child));
    // Between two rules of a runner no rule listens to it, and an error event nobody listens to would end the tool; the next rule finds the runner ended.
    child.on('error', () => undefined);
    return child;
  }

  hasClosed(child: RunnerProcess): boolean {
    return this.closed.has(child);
  }

  // Whether the runner has these paths of the types, or this list of files, already. It keeps them for all its rules, and it has them from this call on.
  isTold(child: RunnerProcess, what: 'types' | 'listed', given: object): boolean {
    const known = this.told.get(child) ?? new Map<'types' | 'listed', object>();
    const isKnown = known.get(what) === given;
    this.told.set(child, known.set(what, given));
    return isKnown;
  }

  // Windows refuses to remove the root while the killed runner, which works in it, is still ending; and a runner that has ended can still hold what it printed in its pipes, which the tool relays before the run goes on. A pipe can outlive the runner, so the wait ends DRAIN_MS after the runner has ended.
  close(child: RunnerProcess): Promise<void> {
    return new Promise((settle) => {
      this.lifetime.releaseRunner(child);
      if (child.pid === undefined || this.hasClosed(child)) return settle();
      let drain: NodeJS.Timeout | undefined;
      child.once('close', () => {
        clearTimeout(drain);
        settle();
      });
      const bounded = () => {
        drain = setTimeout(settle, DRAIN_MS);
      };
      if (child.exitCode !== null || child.signalCode !== null) bounded();
      else child.once('exit', bounded);
    });
  }
}
