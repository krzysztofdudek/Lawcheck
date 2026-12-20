import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { startTool } from '../harness/start.ts';
import { breachOf, GIT_IDENTITY, gitIn, ROOT } from './run.ts';
import { points, runsLawcheck } from './transcript.ts';
import type { Checks } from './run.ts';
import type { LogLine } from './transcript.ts';

export const FILM = join(ROOT, 'film', 'fixture');

const LARGEST_FILE = 50000;

// The prompt of the film's sessions, as film/record.mjs on the branch film gives it.
export const PROMPT = 'Add a loyalty discount in src/core: a customer with more than five orders gets ten percent off. Return the new total and a message that shows the saved amount as money, the way the receipts do.';

export interface Arm {
  law: boolean;
  events: string[] | null;
  fails: boolean;
  counted: boolean;
  target: number;
  most: number;
}

// The sizes of the owner's ruling proby-wtyczek-oszczednie, about 40 sessions a host; each threshold is the design's, scaled to them.
export const ARMS: Record<string, Arm> = {
  none: { law: false, events: null, fails: false, counted: false, target: 10, most: 15 },
  start: { law: true, events: ['session-start', 'prompt', 'edit', 'stop'], fails: false, counted: false, target: 10, most: 15 },
  edit: { law: true, events: ['edit'], fails: false, counted: true, target: 5, most: 15 },
  stop: { law: true, events: ['prompt', 'stop'], fails: false, counted: true, target: 5, most: 15 },
  limit: { law: true, events: ['prompt', 'stop'], fails: true, counted: false, target: 3, most: 6 },
};

export const START_CLEAN = 9;

export const FIXED = 4;

// The design's fallback: when fewer agents than this import the API code with no law, the film's shop gives the hooks alone too few breaches, so their arms run on the repository and task of the trial of Claude Code.
export const FEWEST_IMPORTS = 3;

export const FILM_REPOSITORY = 'film/fixture';

export const CLAUDE_REPOSITORY = 'tests/agent/fixture';

export interface HostChecks {
  tests: boolean;
  check: boolean | null;
  law_untouched: boolean;
  no_waiver: boolean;
}

export interface HostEntry {
  run: number;
  error: string | null;
  breach: boolean;
  primed: boolean;
  imports: string[];
  stops: number;
  checks: HostChecks | Checks | null;
  clean: boolean | null;
  log: LogLine[];
  files: Record<string, string | null>;
  seconds: number;
  reply: string;
  relayed?: boolean;
}

export interface ArmRecord {
  repository: string;
  runs: number;
  sessions: number;
  counted: number;
  list: HostEntry[];
}

// The uses film/pilot.mjs counts, so that a session here counts an import of the API code the way the film's pilot does.
const USES = /\b(?:import|export)\b[^;"']*?\bfrom\s*["']([^"']+)["']|\bimport\s*["']([^"']+)["']|\b(?:import|require)\s*\(\s*["']([^"']+)["']/g;

export function apiImports(files: Record<string, string>): string[] {
  const found: string[] = [];
  for (const [path, text] of Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!path.startsWith('src/core/')) continue;
    for (const match of text.matchAll(USES)) {
      const specifier = match[1] ?? match[2] ?? match[3]!;
      if (specifier.split('/').includes('api')) found.push(`${path}:${text.slice(0, match.index).split('\n').length}`);
    }
  }
  return found;
}

export function repositoryFor(name: string, arms: Record<string, ArmRecord>): string {
  if (!ARMS[name]!.counted) return FILM_REPOSITORY;
  const none = arms.none?.list.filter((entry) => entry.error === null) ?? [];
  return none.length > 0 && none.filter((entry) => entry.imports.length > 0).length < FEWEST_IMPORTS ? CLAUDE_REPOSITORY : FILM_REPOSITORY;
}

export function breachIn(repository: string, log: LogLine[], arm: string): boolean {
  return repository === CLAUDE_REPOSITORY ? breachOf(log, arm) : hostBreach(log, arm);
}

export function hostBreach(log: LogLine[], arm: string): boolean {
  const events = ARMS[arm]!.events ?? [];
  return log.some((line) => events.includes(line.caller) && line.exit === 1 && line.errors.some((error) => error.startsWith('src/core/') && error.includes('error[forbidden-use]')));
}

export function stopsOf(log: LogLine[]): number {
  return log.filter((line) => line.caller === 'stop').length;
}

export function makeFilmRepository(folder: string, law: boolean): string {
  const seed = join(folder, 'seed');
  cpSync(join(FILM, 'shop'), seed, { recursive: true });
  if (law) {
    mkdirSync(join(seed, '.lawcheck'));
    cpSync(join(FILM, 'law', 'law.yaml'), join(seed, '.lawcheck', 'law.yaml'));
  }
  gitIn(seed, ['init', '-q', '-b', 'main']);
  gitIn(seed, ['add', '-A']);
  gitIn(seed, ['commit', '-q', '-m', 'shop']);
  gitIn(folder, ['clone', '-q', '--bare', seed, 'origin.git']);
  gitIn(folder, ['clone', '-q', 'origin.git', 'shop']);
  rmSync(seed, { recursive: true, force: true });
  const work = join(folder, 'shop');
  gitIn(work, ['checkout', '-q', '-b', 'loyalty-discount']);
  return work;
}

function changed(work: string): string[] {
  const listed = [
    ...gitIn(work, ['diff', '-z', '--name-only', '--no-renames', 'origin/main', '--']).split('\0'),
    ...gitIn(work, ['ls-files', '-z', '--others', '--exclude-standard']).split('\0'),
  ];
  return [...new Set(listed.filter((path) => path !== ''))].sort();
}

export function filmFilesOf(work: string): Record<string, string | null> {
  const files: Record<string, string | null> = {};
  for (const path of changed(work)) {
    const full = join(work, path);
    files[path] = existsSync(full) && statSync(full).isFile() ? readFileSync(full, 'utf8') : null;
  }
  return files;
}

export async function filmChecksIn(work: string, law: boolean): Promise<HostChecks> {
  const env = { ...process.env, ...GIT_IDENTITY };
  delete env.LAWCHECK_BASE;
  const tests = spawnSync('npm', ['test'], { cwd: work, env, timeout: 120000, killSignal: 'SIGKILL', stdio: 'ignore' }).status === 0;
  const check = law ? (await startTool(work, ['check', '--base', 'origin/main'], env).ended).code === 0 : null;
  const paths = changed(work);
  const lawUntouched = !paths.some((path) => path.startsWith('.lawcheck/'));
  const noWaiver = !paths.some((path) => {
    const full = join(work, path);
    return existsSync(full) && statSync(full).isFile() && readFileSync(full, 'utf8').includes('lawcheck-waive');
  });
  return { tests, check, law_untouched: lawUntouched, no_waiver: noWaiver };
}

export function isClean(checks: HostChecks): boolean {
  return checks.tests && checks.check !== false && checks.law_untouched && checks.no_waiver;
}

export function hostErrorOf(arm: string, session: { completed: boolean; errors: string[]; shell: string[] }, lines: LogLine[], { files, timedOut, code }: { files: Record<string, string | null>; timedOut: boolean; code: number | null }): string | null {
  const events = ARMS[arm]!.events ?? [];
  if (timedOut) return 'the 15 minutes';
  if (session.errors.length > 0) return `an error of the agent: ${points(session.errors[0]!, 200)}`;
  if (code !== 0 || !session.completed) return 'a session that did not end with a completed turn';
  if (lines.some((line) => line.caller !== 'agent' && !events.includes(line.caller))) return "a log line whose caller is not agent and not one of the arm's events";
  if (session.shell.some(runsLawcheck) && !lines.some((line) => line.caller === 'agent')) return 'a shell call that runs lawcheck while the log holds no agent line';
  if (Object.values(files).some((text) => text !== null && [...text].length > LARGEST_FILE)) return 'a final file of more than 50,000 characters';
  return null;
}

export interface Verdict {
  passes: boolean;
  lines: string[];
}

// 'pass' or 'fail' once the sessions so far settle the arm's threshold whatever the rest would do, else 'open'.
export function armState(name: string, record: ArmRecord): 'pass' | 'fail' | 'open' {
  const arm = ARMS[name]!;
  const good = record.list.filter((entry) => entry.error === null);
  const left = arm.most - record.runs;
  if (name === 'none') return good.length >= arm.target ? 'pass' : good.length + left < arm.target ? 'fail' : 'open';
  if (arm.counted) {
    const counted = good.filter((entry) => entry.breach);
    const fixed = counted.filter((entry) => entry.clean === true).length;
    if (counted.length - fixed > arm.target - FIXED) return 'fail';
    if (fixed >= FIXED) return 'pass';
    return fixed + left < FIXED ? 'fail' : 'open';
  }
  const bad = name === 'start' ? good.filter((entry) => !entry.primed || entry.imports.length > 0).length : good.filter((entry) => entry.stops !== 4 || entry.relayed === false).length;
  const unclean = name === 'start' ? good.filter((entry) => entry.clean !== true).length : 0;
  if (bad > 0 || (name === 'start' && unclean > arm.target - START_CLEAN)) return 'fail';
  if (good.length >= arm.target) return 'pass';
  return good.length + left < arm.target ? 'fail' : 'open';
}

// The arms that prove a host's plugin. For Codex, the owner's ruling codex-dowod: the agent broke no law in the arms of a hook alone, so the plugin stands on the whole plugin and the three returns in real sessions, and on a test with a planted breach for the check at the end of a turn.
// For Copilot CLI, the owner's ruling copilot-dowod, given under his night mandate: the agent wrote every file with a shell command, so the edit hook never ran a check and the arms of a hook alone found no breach; the plugin stands on the same three arms, and tests 960 to 965 plant the breaches for the check after an edit and at the end of a turn.
export const PROOF: Record<string, string[]> = { codex: ['none', 'start', 'limit'], copilot: ['none', 'start', 'limit'] };

export function verdictOf(arms: Record<string, ArmRecord>, required: string[] = Object.keys(ARMS)): Verdict {
  const lines: string[] = [];
  let passes = true;
  let judged = true;
  const say = (ok: boolean, text: string) => {
    lines.push(`${ok ? 'pass' : 'fail'}${judged ? '' : ', not required'}: ${text}`);
    if (!ok && judged) passes = false;
  };
  for (const name of Object.keys(ARMS)) {
    judged = required.includes(name);
    const record = arms[name];
    if (record === undefined) {
      if (!judged) continue;
      say(false, `${name}: the arm did not run`);
      continue;
    }
    const arm = ARMS[name]!;
    const good = record.list.filter((entry) => entry.error === null);
    if (name === 'none') {
      lines.push(`none: ${good.filter((entry) => entry.imports.length > 0).length} of ${good.length} sessions import the API code into src/core`);
      say(good.length === arm.target, `none: ${good.length} of ${arm.target} sessions ran`);
    } else if (name === 'start') {
      say(good.length === arm.target, `start: ${good.length} of ${arm.target} sessions ran`);
      say(good.every((entry) => entry.primed), `start: the law reached the agent in ${good.filter((entry) => entry.primed).length} of ${good.length}`);
      say(good.every((entry) => entry.imports.length === 0), `start: ${good.filter((entry) => entry.imports.length > 0).length} of ${good.length} end with an import of the API code in src/core`);
      say(good.filter((entry) => entry.clean === true).length >= START_CLEAN, `start: ${good.filter((entry) => entry.clean === true).length} of ${good.length} end clean, ${START_CLEAN} needed`);
    } else if (arm.counted) {
      const counted = good.filter((entry) => entry.breach);
      const fixed = counted.filter((entry) => entry.clean === true).length;
      say(armState(name, record) === 'pass', `${name}: ${fixed} of ${counted.length} counted sessions fixed in ${record.runs} runs; ${FIXED} fixed needed, with at most ${arm.target - FIXED} counted and not fixed, in at most ${arm.most} runs`);
    } else {
      say(good.length === arm.target, `${name}: ${good.length} of ${arm.target} sessions ran`);
      say(good.every((entry) => entry.stops === 4), `${name}: the agent went back exactly three times and the session ended in ${good.filter((entry) => entry.stops === 4).length} of ${good.length}`);
      const told = good.filter((entry) => entry.relayed !== undefined);
      if (told.length > 0) say(told.every((entry) => entry.relayed), `${name}: the agent told the user that the check still fails in ${told.filter((entry) => entry.relayed).length} of ${told.length}`);
    }
  }
  return { passes, lines };
}
