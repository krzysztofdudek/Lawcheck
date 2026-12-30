import { dirname, join, resolve } from 'node:path';
import { errorItem, fileUnwritable, codeOf, Stop } from '../../core/report/errors.js';
import { thenAgain } from '../../core/report/next-steps.js';
import { named } from '../../core/text/escapes.js';
import type { Said } from '../../output/guard.js';
import { blockedSaid, hookState, OWN_FOLDER, shownIn, textAt, typed } from '../../steps/opening/guards.js';
import type { Hook, HookState, HookTool, Repository, Spot } from '../../steps/opening/guards.js';
import type { CommandContext } from '../../steps/running/command.js';
import { judgedBy } from './repository.js';
import { ATTRIBUTES_TEXT, hookScript, onlyWithLaw, pastedLines, toolLines } from '../../core/settings/hook-texts.js';
import type { Held, Judged } from '../../core/settings/hook-texts.js';

const PLACE_OF: Record<Hook, 'commit' | 'push'> = { 'pre-commit': 'commit', 'pre-push': 'push' };

export function standsInTheWay(message: string, next: string, lines: string[]): Stop {
  return new Stop([{ ...errorItem('hook-in-the-way', message, { next }), lines: ['', ...lines] }]);
}

export interface NewFile {
  full: string;
  content: string;
  // How an error names it.
  shown: string;
  executable?: boolean;
}

export function writeNewFile({ tools: { disk } }: CommandContext, { full, content, shown, executable = false }: NewFile): boolean {
  try {
    disk.makeFolder(dirname(full));
    return disk.createFile(full, content, executable);
  } catch (error) {
    throw new Stop([fileUnwritable(shown, { cause: codeOf(error) ?? 'the system gave no error code' })]);
  }
}

// A link or a file where a folder of hooks or jobs would be made: writing there would write somewhere else.
export function requireFolder({ tools: { disk } }: CommandContext, top: string, folder: string): void {
  const standing = disk.standingAt(join(top, folder));
  if (standing === null || (!standing.link && standing.leadsTo === 'folder')) return;
  throw standsInTheWay(`${named(folder)} is ${standing.link ? 'a symbolic link' : 'no folder'}, so Lawcheck wrote nothing`, thenAgain(`ask the user to make ${named(folder)} a folder`, 'guard'), []);
}

function held({ tools: { disk } }: CommandContext, { top }: Repository, hook: Hook, file: string): Held {
  const lines = (textAt(disk, join(top, file)) ?? '').split('\n');
  const start = lines.findIndex((line) => line.startsWith(`${hook}:`));
  if (start < 0) return 'nothing';
  const end = lines.findIndex((line, index) => index > start && /^[\w-]+:/.test(line));
  const part = lines.slice(start + 1, end < 0 ? lines.length : end);
  if (part.some((line) => /^ +jobs:/.test(line))) return 'jobs';
  return part.some((line) => /^ +commands:/.test(line)) ? 'commands' : 'hook';
}

const UNDER: Record<Held, (file: string, hook: Hook) => string> = {
  nothing: (file) => `add these lines to ${file}:`,
  hook: (file, hook) => `add these lines under ${hook} in ${file}:`,
  commands: (file, hook) => `add this command under commands of ${hook} in ${file}:`,
  jobs: (file, hook) => `add this job under jobs of ${hook} in ${file}:`,
};

interface There {
  hook: Hook;
  spot: Exclude<Spot, { kind: 'write' | 'blocked' }>;
  // The line from which nobody can tell whether the file runs the check.
  unsure: string | null;
}

function toolNext(tool: HookTool, { hook, file, part }: { hook: Hook; file: string; part: Held }): string {
  if (tool === 'husky') return `add these lines to ${file}, after what it holds:`;
  return tool === 'lefthook' ? UNDER[part](file, hook) : `add this hook to the list under repos in ${file}:`;
}

function hookThere(context: CommandContext, repository: Repository, { hook, spot, unsure }: There): Stop {
  const judged: Judged = judgedBy(context, repository);
  const file = named(typed(repository, spot.file));
  const doubt = unsure === null ? '' : `; Lawcheck sees this line in it and cannot tell whether it runs the check, so look at it: ${unsure}`;
  if (spot.kind === 'husky' || spot.kind === 'lefthook' || spot.kind === 'pre-commit') {
    const part = spot.kind === 'lefthook' ? held(context, repository, hook, spot.file) : 'nothing';
    const said = `${spot.kind} runs the hooks of this repository, so Lawcheck wrote nothing${doubt}`;
    return standsInTheWay(said, toolNext(spot.kind, { hook, file, part }), toolLines(spot.kind, hook, judged, part));
  }
  // The folder of a user or a machine may be named from the root of the disk.
  const exists = context.tools.disk.isThere(resolve(repository.top, spot.file));
  const script = pastedLines(hook, judged);
  const lines = spot.kind === 'theirs' ? onlyWithLaw(repository.prefix, script) : script;
  const put = `add these lines to ${file}, after what it holds and before any line that exits:`;
  const next = exists ? put : `write these lines to ${file} and make it executable:`;
  const message = spot.kind === 'theirs'
    ? `core.hooksPath is ${named(spot.folder)} for you or this machine, and setting it for this repository would switch those hooks off, so Lawcheck wrote nothing`
    : `${named(dirname(spot.file))} holds the hooks git runs here, so Lawcheck wrote nothing`;
  return standsInTheWay(`${message}${doubt}`, next, exists ? lines : ['#!/bin/sh', ...lines]);
}

// The files of .lawcheck's own folder of hooks, which git is told to read in this clone.
function configure({ tools: { git } }: CommandContext, { top }: Repository, wrote: string[]): void {
  const problem = git.setHooksFolder(top, OWN_FOLDER);
  if (problem === null) return;
  const written = wrote.length === 0 ? '' : `; ${wrote.join(' and ')} is written`;
  throw new Stop([fileUnwritable('.git/config', { message: `git cannot set core.hooksPath (${problem})${written}` })]);
}

interface Written {
  full: string;
  file: string;
  configure: boolean;
}

function writeHook(context: CommandContext, repository: Repository, hook: Hook, spot: Written): Said {
  const { top } = repository;
  const inOwn = spot.file.startsWith(`${OWN_FOLDER}/`);
  if (inOwn) requireFolder(context, top, OWN_FOLDER);
  const wrote: string[] = [];
  const script = hookScript(hook, judgedBy(context, repository));
  if (!writeNewFile(context, { full: spot.full, content: script, shown: spot.file, executable: true })) {
    throw hookThere(context, repository, { hook, spot: { kind: 'file', file: spot.file }, unsure: null });
  }
  wrote.push(spot.file);
  const attributes = `${OWN_FOLDER}/.gitattributes`;
  if (inOwn && writeNewFile(context, { full: join(top, attributes), content: ATTRIBUTES_TEXT, shown: attributes })) wrote.push(attributes);
  if (spot.configure) configure(context, repository, wrote);
  const add = wrote.filter((file) => !file.startsWith('/') && !file.startsWith('.git/') && !context.tools.git.ignoresPath(top, file));
  const shown = (files: string[]): string[] => files.map((file) => typed(repository, file));
  const names = { wrote, typed: shown(wrote), add: shown(add) };
  return { kind: 'hooked', place: PLACE_OF[hook], ...names, set: spot.configure, there: spot.file, executable: null };
}

function switchOn(context: CommandContext, repository: Repository, hook: Hook, state: Extract<HookState, { state: 'idle' }>): Said {
  configure(context, repository, []);
  const executable = context.tools.disk.isRunnable(state.full) ? null : typed(repository, shownIn(repository.top, state.full));
  return { kind: 'hooked', place: PLACE_OF[hook], wrote: [], typed: [], set: true, there: state.file, add: [], executable };
}

export function guardHook(context: CommandContext, repository: Repository, hook: Hook): Said {
  const state = hookState(context.tools, repository, hook);
  if (state.state === 'on') return { kind: 'already', place: PLACE_OF[hook], file: state.file };
  if (state.state === 'idle' && state.configure) return switchOn(context, repository, hook, state);
  if (state.state === 'idle') return { kind: 'idle', file: state.file, fix: state.fix };
  if (state.spot.kind === 'blocked') {
    const next = thenAgain('ask the user to set core.hooksPath to a folder git can read here, or to unset it', `guard ${PLACE_OF[hook]}`);
    throw standsInTheWay(`${blockedSaid(state.spot)}, and Lawcheck wrote nothing`, next, []);
  }
  if (state.spot.kind !== 'write') throw hookThere(context, repository, { hook, spot: state.spot, unsure: state.unsure?.line ?? null });
  return writeHook(context, repository, hook, state.spot);
}
