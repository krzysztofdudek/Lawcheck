import { dirname, join } from 'node:path';
import { errorItem, fileUnwritable, codeOf, Stop } from '../../core/report/errors.js';
import { thenAgain } from '../../core/report/next-steps.js';
import { named } from '../../core/text/escapes.js';
import type { Said } from '../../output/guard.js';
import { hookState, OWN_FOLDER, shownIn } from '../../steps/opening/guards.js';
import type { Hook, HookState, Repository, Spot } from '../../steps/opening/guards.js';
import type { CommandContext } from '../../steps/running/command.js';
import { judgedBy } from './repository.js';
import { ATTRIBUTES_TEXT, hookScript, pastedLines, toolLines } from './texts.js';
import type { Judged } from './texts.js';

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

const TOOL_NEXT: Record<'husky' | 'lefthook' | 'pre-commit', (file: string, hook: Hook) => string> = {
  husky: (file) => `add these lines to ${file}, after what it holds:`,
  lefthook: (file, hook) => `add this command under ${hook} in ${file}:`,
  'pre-commit': (file) => `add this hook to the list under repos in ${file}:`,
};

function hookThere(context: CommandContext, repository: Repository, hook: Hook, spot: Exclude<Spot, { kind: 'write' }>): Stop {
  const judged: Judged = judgedBy(context, repository);
  if (spot.kind === 'husky' || spot.kind === 'lefthook' || spot.kind === 'pre-commit') {
    return standsInTheWay(`${spot.kind} runs the hooks of this repository, so Lawcheck wrote nothing`, TOOL_NEXT[spot.kind](spot.file, hook), toolLines(spot.kind, hook, judged));
  }
  const exists = context.tools.disk.isThere(join(repository.top, spot.file));
  const script = pastedLines(hook, judged);
  const lines = spot.kind === 'theirs' ? onlyWithLaw(repository.prefix, script) : script;
  const next = exists ? `add these lines to ${named(spot.file)}, after what it holds and before any line that exits:` : `write these lines to ${named(spot.file)} and make it executable:`;
  const message = spot.kind === 'theirs'
    ? `core.hooksPath is ${named(spot.folder)} for you or this machine, and setting it for this repository would switch those hooks off, so Lawcheck wrote nothing`
    : `${named(dirname(spot.file))} holds the hooks git runs here, so Lawcheck wrote nothing`;
  return standsInTheWay(message, next, exists ? lines : ['#!/bin/sh', ...lines]);
}

// A hook of a folder that serves every repository of the user must leave the others alone.
function onlyWithLaw(prefix: string, lines: string[]): string[] {
  const law = `${prefix === '' ? '' : `${prefix}/`}.lawcheck/law.yaml`;
  return [`if [ -f '${law.replaceAll("'", `'\\''`)}' ]; then`, ...lines.map((line) => `  ${line}`), 'fi'];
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
    throw hookThere(context, repository, hook, { kind: 'file', file: spot.file });
  }
  wrote.push(spot.file);
  const attributes = `${OWN_FOLDER}/.gitattributes`;
  if (inOwn && writeNewFile(context, { full: join(top, attributes), content: ATTRIBUTES_TEXT, shown: attributes })) wrote.push(attributes);
  if (spot.configure) configure(context, repository, wrote);
  const add = wrote.filter((file) => !file.startsWith('/') && !file.startsWith('.git/') && !context.tools.git.ignoresPath(top, file));
  return { kind: 'hooked', place: PLACE_OF[hook], wrote, set: spot.configure, there: spot.file, add, executable: null };
}

function switchOn(context: CommandContext, repository: Repository, hook: Hook, state: Extract<HookState, { state: 'idle' }>): Said {
  configure(context, repository, []);
  const executable = context.tools.disk.isRunnable(state.full) ? null : shownIn(repository.top, state.full);
  return { kind: 'hooked', place: PLACE_OF[hook], wrote: [], set: true, there: state.file, add: [], executable };
}

export function guardHook(context: CommandContext, repository: Repository, hook: Hook): Said {
  const state = hookState(context.tools, repository, hook);
  if (state.state === 'on') return { kind: 'already', place: PLACE_OF[hook], file: state.file };
  if (state.state === 'idle' && state.configure) return switchOn(context, repository, hook, state);
  if (state.state === 'idle') return { kind: 'idle', file: state.file, fix: state.fix };
  if (state.spot.kind !== 'write') throw hookThere(context, repository, hook, state.spot);
  return writeHook(context, repository, hook, state.spot);
}
