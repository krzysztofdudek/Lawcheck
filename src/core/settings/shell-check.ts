import { folderBelow } from '../text/folders.js';
import { failureCounts, isLawcheck, programOf, reached, shellCommands } from './shell-commands.js';
import type { Command } from './shell-commands.js';

// Whether a shell text runs lawcheck check for one law, with its failure counting. When this cannot be told, the line that left the doubt is kept.
export type Read = { state: 'runs' } | { state: 'unknown'; line: string } | { state: 'none' };

export interface Script {
  text: string;
  // Where it starts, from the top of the work tree; null when the file does not say.
  folder: string | null;
  // Whether what runs it stops at the first command that fails.
  errexit: boolean;
}

export interface Law {
  // The folder of the law below the top.
  prefix: string;
  scripts: Record<string, string>;
}

export const NONE: Read = { state: 'none' };
const RUNS: Read = { state: 'runs' };

export function best(reads: Read[]): Read {
  return reads.find((read) => read.state === 'runs') ?? reads.find((read) => read.state === 'unknown') ?? NONE;
}

// A doubt laid over what was read: a sure call is no longer sure.
export function doubted(read: Read, line: string): Read {
  return read.state === 'runs' ? { state: 'unknown', line } : read;
}

interface Block {
  kind: 'if' | 'loop' | 'other' | 'sub' | 'group';
  // An if that only asks whether this law is there.
  lawThere: boolean;
  // The calls inside it, and for an if whether each branch so far had a sure one.
  found: Read[];
  branches: boolean[];
  folder: string | null;
  errexit: boolean;
}

interface Walk {
  law: Law;
  commands: Command[];
  lines: string[];
  folder: string | null;
  errexit: boolean;
  // Set once something may leave before what follows.
  left: boolean;
  blocks: Block[];
  found: Read[];
  seen: Set<string>;
}

// One command of the walk, with its index among all of them.
interface At {
  walk: Walk;
  command: Command;
  index: number;
}

const inner = (walk: Walk): Read[] => walk.blocks.at(-1)?.found ?? walk.found;
const written = ({ walk, command }: At): string => (walk.lines[command.line] ?? command.words.join(' ')).trim();
const countsAt = ({ walk, index }: At): boolean | null => failureCounts(walk.commands, index, walk.errexit);

const VALUED = new Set(['--base', '--law-from', '--sarif', '--max-calls']);
const PLAIN = new Set(['--full', '--strict', '--review', '--again', '--json', '--tap']);

// Whether the arguments of check judge the change by the law of the checkout or of a commit, and not named files or another law.
function wholeCheck(args: string[]): boolean {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? '';
    if (VALUED.has(arg)) i++;
    else if (!PLAIN.has(arg)) return false;
  }
  return true;
}

// Whether the command runs in a folder whose check is the one of this law: yes, a folder below it which may hold another law, or no.
function place({ prefix }: Law, folder: string): 'here' | 'below' | 'elsewhere' {
  if (folder === prefix) return 'here';
  return prefix !== '' && folder.startsWith(`${prefix}/`) ? 'below' : 'elsewhere';
}

function callRead(at: At, args: string[]): Read {
  const { walk, command, index } = at;
  const unknown: Read = { state: 'unknown', line: written(at) };
  if (walk.folder === null) return unknown;
  const where = place(walk.law, walk.folder);
  if (where !== 'here') return where === 'below' ? unknown : NONE;
  const counts = countsAt(at);
  if (counts === false) return NONE;
  const asked = ['!', 'if', 'while'].includes(command.words[0] ?? '');
  const sure = counts === true && !asked && !walk.left && reached(walk.commands, index) && wholeCheck(args);
  return sure ? RUNS : unknown;
}

// The folder after cd: null when the word does not say one.
function moved(folder: string | null, target: string | undefined): string | null {
  if (target === undefined) return null;
  const fromTop = /^\$(\(git rev-parse --show-toplevel\)|top|\{top\})(\/|$)/.exec(target);
  const rest = fromTop === null ? target : target.slice(fromTop[0].length);
  const start = fromTop === null ? folder : '';
  if (start === null || /[$`*?~]/.test(rest) || rest.startsWith('/')) return null;
  return folderBelow(start, rest);
}

function lawTest({ prefix }: Law, words: string[]): boolean {
  const law = `${prefix === '' ? '' : `${prefix}/`}.lawcheck/law.yaml`;
  return [`if [ -f ${law} ]`, `if test -f ${law}`].includes(words.join(' '));
}

function blockKind(words: string[]): Block['kind'] | null {
  const word = words[0] ?? '';
  if (word === 'if') return 'if';
  if (word === 'while') return words[1] === 'read' ? 'loop' : 'other';
  if (word === 'until' || word === 'for' || word === 'case' || word.endsWith('()')) return 'other';
  return word === '(' ? 'sub' : word === '{' ? 'group' : null;
}

function open(walk: Walk, words: string[]): void {
  const kind = blockKind(words);
  if (kind === null) return;
  const lawThere = kind === 'if' && lawTest(walk.law, words);
  walk.blocks.push({ kind, lawThere, found: [], branches: [], folder: walk.folder, errexit: walk.errexit });
}

// What an if says: the call of the law's own test, or one that every branch makes.
function ifRead(block: Block, read: Read, line: string): Read {
  const every = [...block.branches, read.state === 'runs'];
  if (block.lawThere) return every[0] === true ? RUNS : doubted(read, line);
  return every.length > 1 && every.every(Boolean) ? read : doubted(read, line);
}

// What a closed block says to the text around it.
function close(at: At): void {
  const { walk, command } = at;
  // The ) of a pattern of case closes no block.
  if (command.words[0] === ')' && walk.blocks.at(-1)?.kind !== 'sub') return;
  const block = walk.blocks.pop();
  if (block === undefined) return;
  const line = written(at);
  let read = best(block.found);
  if (block.kind === 'if') read = ifRead(block, read, line);
  if (block.kind === 'other') read = doubted(read, line);
  if (block.kind === 'sub') {
    walk.folder = block.folder;
    walk.errexit = block.errexit;
  }
  if (['||', '&&', '|', '&'].includes(command.after) && countsAt(at) !== true) read = doubted(read, line);
  inner(walk).push(read);
}

function branch(walk: Walk): void {
  const block = walk.blocks.at(-1);
  if (block?.kind !== 'if') return;
  block.branches.push(best(block.found).state === 'runs');
  // A doubt of one branch stays; a sure call of one branch waits for the others.
  block.found = block.found.filter((read) => read.state !== 'none');
}

// A text that a command starts: what it says counts as the command itself does.
function within(at: At, text: string, errexit: boolean): Read {
  const { walk, index } = at;
  const read = readScript({ text, errexit, folder: walk.folder }, walk.law, walk.seen);
  if (read.state === 'none') return read;
  const counts = countsAt(at);
  if (counts === false) return NONE;
  return counts === true && !walk.left && reached(walk.commands, index) ? read : doubted(read, written(at));
}

// The script of the project that the words run, if any.
function projectScript(walk: Walk, [first = '', second = '', third = '']: string[]): string | null {
  if (!/^(npm|pnpm|yarn|bun)$/.test(first)) return null;
  const name = second === 'run' ? third : second;
  const text = Object.hasOwn(walk.law.scripts, name) && !walk.seen.has(name) ? (walk.law.scripts[name] ?? null) : null;
  if (text !== null) walk.seen.add(name);
  return text;
}

const SILENT = new Set(['echo', 'printf', ':', 'true', 'git', 'grep', 'cat']);

// The program of a command: lawcheck itself, a shell, a script of the project, or something that may start lawcheck.
function startedBy(at: At, words: string[]): Read {
  const [first = '', second = '', third = ''] = words;
  if (isLawcheck(first)) return second === 'check' ? callRead(at, words.slice(2)) : NONE;
  if (/(^|\/)(ba|da|k|z)?sh$/.test(first) && /^-[a-z]*c$/.test(second)) return within(at, third, second.includes('e'));
  const script = projectScript(at.walk, words);
  if (script !== null) return within(at, script, false);
  const may = !SILENT.has(first) && words.some((word, index) => isLawcheck(word) && words[index + 1] === 'check');
  return may ? { state: 'unknown', line: written(at) } : NONE;
}

function errexitAfter(errexit: boolean, words: string[]): boolean {
  const said = words.join(' ');
  if (/ -[a-z]*e|-o errexit/.test(said)) return true;
  return errexit && !/ \+[a-z]*e/.test(said);
}

// A bare exit right after a check leaves with what the check said.
function leaves({ walk, index }: At, argument: string | undefined): boolean {
  if (argument === '0') return true;
  return argument === undefined && !programOf(walk.commands[index - 1]?.words ?? []).some(isLawcheck);
}

function simple(at: At): void {
  const { walk, command } = at;
  const words = programOf(command.words.filter((word, index) => !(index === 0 && ['if', '!', 'while'].includes(word))));
  const [program = '', argument] = words;
  if (program === 'cd') walk.folder = moved(walk.folder, argument);
  else if (program === 'set') walk.errexit = errexitAfter(walk.errexit, words);
  else if (program === 'exit') walk.left ||= leaves(at, argument);
  else inner(walk).push(startedBy(at, words));
}

function step(at: At): void {
  const { walk, command } = at;
  const word = command.words[0] ?? '';
  open(walk, command.words);
  if (word === 'else' || word === 'elif') branch(walk);
  if (/^(fi|done|esac|\}|\))$/.test(word)) close(at);
  else simple(at);
}

export function readScript(script: Script, law: Law, seen: Set<string> = new Set()): Read {
  const shebang = /^#!.*/.exec(script.text)?.[0];
  if (shebang !== undefined && !/\b(ba|da|k|z)?sh\b/.test(shebang)) {
    return script.text.includes('lawcheck') ? { state: 'unknown', line: shebang } : NONE;
  }
  const errexit = script.errexit || /\s-[a-z]*e/.test(shebang ?? '');
  const commands = shellCommands(script.text);
  const lines = script.text.split('\n');
  const walk: Walk = { law, commands, lines, folder: script.folder, errexit, left: false, blocks: [], found: [], seen };
  commands.forEach((command, index) => step({ walk, command, index }));
  const unclosed = walk.blocks.flatMap((block) => block.found.map((read) => doubted(read, script.text.trim())));
  return best([...walk.found, ...unclosed]);
}
