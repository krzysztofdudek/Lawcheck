import { Stop, tooManyLines, tooManyNodes } from '../../core/report/errors.js';
import { HEAVY_BYTES, LINE_BYTES, MEMORY_RESERVE_BYTES, MESSAGE_CHARS, NODE_BYTES, RUN_FINDINGS, RUN_MESSAGE_CHARS } from '../../core/report/limits.js';
import { FindingBudget } from '../../core/rule-answers/budget.js';
import { slowMessage } from '../../core/rule-answers/outcome-error.js';
import type { RawFinding, RuleFile, RuleOutcome } from '../../core/rule-answers/shapes.js';
import { pathsIn, validate, validateProject } from '../../core/rule-answers/validate.js';
import { countLineEnds } from '../../core/text/lines.js';
import { count } from '../../core/text/numbers.js';
import { nodesOf } from '../../protocol/flat-tree.js';
import { availableToSize } from '../machine/capacity.js';
import { readFromRunner } from '../../protocol/runner-messages.js';
import type { AskedOfProject, FromRunner, ToRunner } from '../../protocol/runner-messages.js';
import type { StepRecord } from '../machine/step-record.js';
import { whyNotStarted } from '../processes/runner-program.js';
import type { RunnerProcess } from '../processes/runner-program.js';
import { CallClock } from './clock.js';
import type { ReadClock } from './clock.js';
import type { Runners } from './runners.js';
import type { ProjectAnswer, RuleRun, Sized } from '../../core/doors/rules.js';

// docs/script-rules.md: 30 seconds for the load and for each call, and 120 for the one call about the whole project. Only a test changes it, from an entry of its own that sets it before it starts the tool; no option, variable or file a user controls reaches it, and a rule runs in a process of its own, which cannot.
export const LIMITS = { ruleMs: 30_000, projectMs: 120_000 };

export interface Shared {
  record: StepRecord;
  runners: Runners;
  reads: ReadClock;
}

export interface Driven {
  outcome: RuleOutcome;
  runner: RunnerProcess | null;
  timed?: boolean;
  gaveUp?: boolean;
}

interface Call {
  // Null for the one call of a rule about the whole project.
  file: RuleFile | null;
  serving: number;
  asked: Set<AskedOfProject>;
}

const NO_ONE_FILE: Sized = { path: '', chars: 0 };

const sized = ({ path, text }: RuleFile): Sized => ({ path, chars: text.length });

function closeHandle(handle: unknown): void {
  if (handle === undefined || handle === null) return;
  const held = handle as { destroy?(): void; close?(): void };
  if (held.destroy) held.destroy();
  else held.close?.();
}

export class RuleInRunner {
  private readonly ended = Promise.withResolvers<Driven>();
  private readonly child: RunnerProcess;
  private readonly clock: CallClock;
  private readonly budget: FindingBudget;
  private readonly findings: RawFinding[] = [];
  private readonly paths = new Map<string, string[]>();
  private started: boolean;
  private settled = false;
  private clean = false;
  private timed = false;
  private gaveUp = false;
  private waiting: ((message: FromRunner) => void) | null = null;
  private current: Call | null = null;
  private stage = 'in its load';
  private leftover = false;
  private isFull = false;
  private limitMs: number;

  constructor(
    private readonly shared: Shared,
    private readonly run: RuleRun,
    held: RunnerProcess | null,
  ) {
    const timeoutMs = run.timeoutMs ?? LIMITS.ruleMs;
    this.limitMs = timeoutMs;
    this.budget = run.budget ?? new FindingBudget();
    this.child = held ?? shared.runners.start(run.root, run.quiet === true);
    this.started = held !== null;
    this.clock = new CallClock(timeoutMs, shared.reads, () => {
      this.timed = true;
      this.end({ crash: `passes ${this.limitMs / 1000} seconds ${this.where()}` });
    });
  }

  drive(): Promise<Driven> {
    const { signal, giveUp } = this.run;
    signal?.addEventListener('abort', this.stop, { once: true });
    if (signal?.aborted) this.stop();
    giveUp?.addEventListener('abort', this.yieldRunner, { once: true });
    if (giveUp?.aborted) this.yieldRunner();
    this.child.on('error', this.onError);
    this.child.on('exit', this.onExit);
    this.child.on('internalMessage', this.onInternal);
    this.child.on('message', this.onMessage);
    if (!this.settled) this.begin();
    return this.ended.promise;
  }

  private begin(): void {
    if (!this.started) return this.clock.start();
    if (this.child.exitCode !== null || this.child.signalCode !== null || !this.child.connected) return this.endedEarly();
    this.load();
  }

  private readonly stop = (): void => {
    this.end({ slow: slowMessage(`not finished ${this.stage}`) });
  };

  private readonly yieldRunner = (): void => {
    this.gaveUp = true;
    this.stop();
  };

  private readonly onError = (error: Error): void => {
    this.end(this.started ? error : { broken: `the runner of script rules did not start: ${error.message}` });
  };

  private readonly failed = (error: unknown): void => {
    this.end(error instanceof Error ? error : new Error(String(error)));
  };

  private readonly onExit = (code: number | null, signal: NodeJS.Signals | null): void => {
    if (this.settled) return;
    if (this.started) return this.endedEarly();
    this.end({ broken: whyNotStarted(this.run.root, `it ended with ${code ?? signal} before it started`) });
  };

  // A rule can send a handle through the channel, its own standard error among them, with a message or with one of Node's internal messages, and the tool's copy would keep that pipe open.
  private readonly onInternal = (_message: unknown, handle: unknown): void => closeHandle(handle);

  private readonly onMessage = (data: unknown, handle: unknown): void => {
    closeHandle(handle);
    // What was on its way when the rule ended is for nobody. A runner told to end while it starts still says that it is ready, and a rule loaded then would start a clock that nothing stops.
    if (this.settled) return;
    const message = readFromRunner(data);
    if (message?.kind === 'ready' && !this.started) {
      this.started = true;
      this.clock.stop();
      return this.load();
    }
    if (message?.kind === 'background') return this.end({ crash: `fails in the background${message.load === true ? ' in its load' : ''}: ${message.message}` });
    if (message?.kind === 'ask') return this.serve(message);
    if (message === null || this.waiting === null) return this.endedByRule();
    this.waiting(message);
  };

  private where(): string {
    return this.leftover ? 'after a call that left work running' : this.stage;
  }

  private endedEarly(): void {
    this.end({ crash: `ends before answering ${this.where()}` });
  }

  private endedByRule(): void {
    this.end({ crash: `writes to the runner's channel ${this.stage}` });
  }

  private end(outcome: RuleOutcome | Error): void {
    if (this.settled) return;
    this.settled = true;
    this.clock.stop();
    this.run.signal?.removeEventListener('abort', this.stop);
    this.run.giveUp?.removeEventListener('abort', this.yieldRunner);
    const { resolve, reject } = this.ended;
    if (!(outcome instanceof Error) && 'findings' in outcome && this.mayBeKept()) {
      this.letGo();
      return resolve({ outcome, runner: this.child });
    }
    const { timed, gaveUp } = this;
    void this.shared.runners.close(this.child).then(() => {
      if (outcome instanceof Error) reject(outcome);
      else resolve({ outcome, runner: null, timed, gaveUp });
    });
  }

  private mayBeKept(): boolean {
    return this.run.shared === true && this.clean && !this.isFull && !this.shared.runners.hasClosed(this.child) && this.child.connected;
  }

  private letGo(): void {
    this.child.off('error', this.onError);
    this.child.off('exit', this.onExit);
    this.child.off('internalMessage', this.onInternal);
    this.child.off('message', this.onMessage);
  }

  private post(message: ToRunner): void {
    void this.sent(message);
  }

  private ask(message: ToRunner, onAnswer: (answer: FromRunner) => void, limitMs = this.run.timeoutMs ?? LIMITS.ruleMs): void {
    this.limitMs = limitMs;
    this.clock.start(limitMs);
    this.waiting = (answer) => {
      this.clock.stop();
      this.waiting = null;
      this.current = null;
      onAnswer(answer);
    };
    this.post(message);
  }

  private load(): void {
    const { ruleFile, rule, filesOf, project, entry = 'check' } = this.run;
    const limits = { messageChars: MESSAGE_CHARS, findings: RUN_FINDINGS, chars: RUN_MESSAGE_CHARS };
    if (!this.shared.runners.isTold(this.child, 'types', filesOf)) this.post({ kind: 'types', filesOf });
    if (project !== undefined && !this.shared.runners.isTold(this.child, 'listed', project.list)) this.post({ kind: 'listed', list: project.list });
    this.ask({ kind: 'load', file: ruleFile, rule, entry, limits }, (answer) => {
      if (answer.kind === 'load-failed') {
        const { missing } = answer;
        return this.end({ crash: `fails to load: ${answer.message}`, ...(missing === undefined ? {} : { missing }) });
      }
      if (answer.kind === 'uncloneable') return this.end({ crash: `fails to load: ${answer.message}` });
      if (answer.kind !== 'loaded') return this.endedByRule();
      if (project === undefined) this.callNext(0);
      else this.callProject();
    });
  }

  // A file this long is a portion of its own, so what the run and the system lose of their memory while its rules run is that file's.
  private judging({ path, chars }: Sized): void {
    this.shared.record.step(this.step(), chars > HEAVY_BYTES ? path : '');
  }

  private step(): string {
    return `judging the ${this.run.project === undefined ? 'files' : 'whole project'} for ${this.asker()}`;
  }

  private asker(): string {
    const { project, entry, rule } = this.run;
    if (project !== undefined) return `the project-wide rule ${rule}`;
    return `the ${entry === 'companion' ? 'companion of the reviewer rule' : 'script rule'} ${rule}`;
  }

  private linesPastMemory(path: string, text: string): Stop | null {
    if (text.length <= HEAVY_BYTES) return null;
    const room = this.shared.record.memory();
    const lines = countLineEnds(text);
    return lines * LINE_BYTES > room.bound ? new Stop([tooManyLines(this.step(), path, { lines, room })]) : null;
  }

  // A runner keeps the room its largest tree took, so where that is much of what the system had left, the next rule gets a runner of its own.
  private treePastMemory(path: string, value: ProjectAnswer): Stop | null {
    if (!('tree' in value) || value.tree === null) return null;
    const nodes = nodesOf(value.tree);
    const needs = nodes * NODE_BYTES;
    const left = needs < MEMORY_RESERVE_BYTES ? null : availableToSize();
    if (left === null) return null;
    this.isFull ||= needs > left / 2;
    return needs > left ? new Stop([tooManyNodes(`reading the tree of ${path} for ${this.asker()}`, path, nodes)]) : null;
  }

  private callProject(): void {
    this.stage = 'on the whole project';
    this.judging(NO_ONE_FILE);
    this.current = { file: null, serving: 0, asked: new Set() };
    this.ask({ kind: 'project' }, (answer) => {
      const crash = this.take(null, answer);
      if (crash !== null) return this.end({ crash });
      this.finish();
    }, this.run.timeoutMs ?? LIMITS.projectMs);
  }

  private callNext(index: number): void {
    const file = this.run.files[index];
    if (file === undefined) return this.finish();
    this.stage = `on ${file.path}`;
    this.judging(sized(file));
    const past = this.linesPastMemory(file.path, file.text);
    if (past !== null) return this.end(past);
    this.current = { file, serving: 0, asked: new Set() };
    const payload = { path: file.path, type: file.type?.id ?? null, text: file.text, lines: file.lines };
    this.ask({ kind: 'call', file: payload }, (answer) => {
      const crash = this.take(file, answer);
      if (crash !== null) return this.end({ crash });
      this.callNext(index + 1);
    });
  }

  private finish(): void {
    this.stage = 'after its last call';
    this.ask({ kind: 'finish' }, (answer) => {
      if (answer.kind !== 'finished') return this.endedByRule();
      this.clean = answer.clean === true;
      const reads = answer.reads === null ? {} : { reads: answer.reads };
      this.end(this.run.entry === 'companion' ? { findings: this.findings, paths: this.paths } : { findings: this.findings, ...reads });
    });
  }

  private take(file: RuleFile | null, answer: FromRunner): string | null {
    const about = file === null ? 'the whole project' : file.path;
    this.leftover = 'left' in answer && answer.left === true;
    switch (answer.kind) {
      case 'threw':
        return `throws on ${about}: ${answer.message}`;
      case 'uncloneable':
        return `returns a value the channel cannot carry for ${about}: ${answer.message}`;
      case 'too-long':
        return `returns a message of ${count(answer.count)} characters for ${about}, and a message holds at most ${count(MESSAGE_CHARS)}`;
      case 'too-many':
        this.budget.take(this.run.rule, this.findings, { count: answer.count, chars: answer.chars });
        return null;
      case 'result':
        return this.takeResult(file, answer.value);
      default:
        return `writes to the runner's channel ${this.stage}`;
    }
  }

  private takeResult(file: RuleFile | null, value: unknown): string | null {
    if (file !== null && this.run.entry === 'companion') {
      const returned = pathsIn(value);
      if ('problem' in returned) return `returns ${returned.problem} for ${file.path}`;
      this.paths.set(file.path, returned);
      return null;
    }
    const { rule, project } = this.run;
    const checked = file === null ? validateProject(rule, value, (path) => project?.isListed(path) === true) : validate(rule, value, file);
    if ('problem' in checked) return `returns ${checked.problem} for ${file === null ? 'the whole project' : file.path}`;
    this.budget.take(rule, this.findings, checked.findings);
    return null;
  }

  // The time Lawcheck takes to read what the rule asks for is not the rule's, so the call's clock stops while it reads.
  private serve({ id, what, at }: { id: number; what: AskedOfProject; at?: number }): void {
    const call = this.current;
    const { serve } = this.run;
    if (call?.file === null) return this.serveProject(call, { id, what, at });
    // The runner asks for each at most once a call, so a second ask is the rule's own write to the channel, and each one would cost the tool a read while the call's clock stands still.
    if (call === null || call.file === null || serve === undefined || what === 'read' || call.asked.has(what)) return this.endedByRule();
    const { file } = call;
    call.asked.add(what);
    if (call.serving++ === 0) this.clock.pause();
    const answer = async () => {
      if (file.text.length > HEAVY_BYTES) await this.run.alone?.();
      return serve(what, file);
    };
    this.shared.reads.during(answer).then(
      (value) => {
        if (this.settled || this.current !== call) return;
        const past = this.treePastMemory(file.path, value);
        if (past !== null) return this.end(past);
        this.judging(sized(file));
        this.post({ kind: 'answer', id, value });
        if (--call.serving === 0) this.clock.goOn();
      },
      this.failed,
    );
  }

  // A rule about the whole project may ask for a file again, since nothing of it is kept, and for many at once. Its clock stands still while its asks wait for their turn or are read, and goes on while an answer is on its way to it: a rule that computes without end takes no answer.
  private serveProject(call: Call, { id, what, at }: { id: number; what: AskedOfProject; at?: number }): void {
    const { project } = this.run;
    if (project === undefined || at === undefined || at >= project.list.paths.length) return this.endedByRule();
    if (call.serving++ === 0) this.clock.pause();
    const isOver = () => this.settled || this.current !== call;
    const deliver = async (value: ProjectAnswer, of: Sized): Promise<void> => {
      if (isOver()) return;
      const past = 'text' in value ? this.linesPastMemory(of.path, value.text ?? '') : this.treePastMemory(of.path, value);
      if (past !== null) return this.end(past);
      this.isFull ||= of.chars > HEAVY_BYTES;
      this.judging(of);
      this.clock.goOn();
      await Promise.race([this.sent({ kind: 'answer', id, value }), this.ended.promise]);
      if (--call.serving > 0 && !isOver()) this.clock.pause();
    };
    const reading = <T>(read: () => Promise<T>) => this.shared.reads.during(read);
    project.serve(what, at, { reading, alone: this.run.alone ?? (async () => undefined), isOver, deliver }).catch(this.failed);
  }

  private sent(message: ToRunner): Promise<void> {
    return new Promise((resolve) => {
      this.child.send(message, (error) => {
        if (error) this.endedEarly();
        resolve();
      });
    });
  }
}
