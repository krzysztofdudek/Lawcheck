import { posix } from 'node:path';
import { tokensOf } from './shell-words.js';
import type { Token } from './shell-words.js';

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

interface Command {
  words: string[];
  // The operator before and after it.
  before: string;
  after: string;
  line: number;
}

function commandsOf(tokens: Token[]): Command[] {
  const out: Command[] = [];
  let words: string[] = [];
  let before = '\n';
  let line = 0;
  const end = (after: string): void => {
    if (words.length > 0) out.push({ words, before, after, line });
    words = [];
  };
  for (let at = 0; at < tokens.length; at++) {
    const token = tokens[at]!;
    // name() opens a function, which is one word here.
    if (token.text === '(' && token.op && words.length === 1 && tokens[at + 1]?.text === ')') {
      words = [`${words[0]!}()`];
      at++;
      continue;
    }
    if (!token.op) {
      if (words.length === 0) line = token.line;
      words.push(token.text);
      continue;
    }
    if (token.text === '(' || token.text === ')') {
      end(';');
      out.push({ words: [token.text], before, after: ';', line: token.line });
      before = ';';
      continue;
    }
    // A line break after && or || goes on with the same list.
    if (token.text === '\n' && words.length === 0 && (before === '&&' || before === '||' || before === '|')) continue;
    const last = out.at(-1);
    if (words.length === 0 && last !== undefined && (last.words[0] === ')' || /^(fi|done|esac|\})$/.test(last.words[0]!))) last.after = token.text;
    end(token.text);
    before = token.text;
  }
  end('\n');
  return out;
}

const CLOSERS = new Set(['fi', 'done', 'esac', '}', ')']);
const WRAPPERS = new Set(['exec', 'time', 'env', 'command', 'then', 'do', 'else', '{']);
const SILENT = new Set(['echo', 'printf', ':', 'true', 'git', 'grep', 'cat']);
const FAILS = /^(exit|return)( ([1-9]\d*|\$\?|"\$\?"))?$|^false$/;

const isLawcheck = (word: string): boolean => /(^|\/)lawcheck(@[\w.^~-]+)?(\.cmd)?$/.test(word);

// The words from the program on, with what starts it taken off: assignments, npx and the like.
function programOf(words: string[]): string[] {
  let rest = words;
  for (;;) {
    const [first, second] = rest;
    if (first === undefined) return rest;
    if (WRAPPERS.has(first) || /^\w+=/.test(first)) rest = rest.slice(1);
    else if (first === 'npx' || first === 'bunx') rest = flagless(rest.slice(1));
    else if ((first === 'pnpm' || first === 'yarn') && (second === 'exec' || second === 'dlx')) rest = flagless(rest.slice(2));
    else if ((first === 'pnpm' || first === 'yarn') && second !== undefined && isLawcheck(second)) rest = rest.slice(1);
    else if ((first === 'npm' && second === 'exec') || (first === 'bun' && second === 'x')) rest = flagless(rest.slice(2));
    else return rest;
  }
}

function flagless(words: string[]): string[] {
  const start = words.findIndex((word) => !/^(--no-install|--no|--yes|-y|--)$/.test(word));
  return start < 0 ? [] : words.slice(start);
}

const VALUED = new Set(['--base', '--law-from', '--sarif', '--max-calls']);
const PLAIN = new Set(['--full', '--strict', '--review', '--again', '--json', '--tap']);

// Whether the arguments of check judge the change by the law of the checkout or of a commit, and not named files or another law.
function wholeCheck(args: string[]): boolean {
  for (let i = 0; i < args.length; i++) {
    if (VALUED.has(args[i]!)) i++;
    else if (!PLAIN.has(args[i]!)) return false;
  }
  return true;
}

interface Block {
  kind: 'if' | 'loop' | 'other' | 'sub' | 'group';
  // An if that only asks whether this law is there.
  lawThere: boolean;
  // The calls inside it that count, and for an if whether each branch so far had one.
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
  left: string | null;
  blocks: Block[];
  found: Read[];
  seen: Set<string>;
}

const top = (walk: Walk): Read[] => walk.blocks.at(-1)?.found ?? walk.found;
const lineOf = (walk: Walk, command: Command): string => (walk.lines[command.line] ?? command.words.join(' ')).trim();

// Whether nothing but closing words stands after the command, so its exit is the exit of the text.
function isLast(walk: Walk, index: number): boolean {
  let rest = index + 1;
  while (rest < walk.commands.length) {
    const { words, after } = walk.commands[rest]!;
    if (words[0] === 'else' || words[0] === 'elif') {
      // The other branch of the same if does not run after this one.
      let depth = 0;
      for (; rest < walk.commands.length; rest++) {
        const first = walk.commands[rest]!.words[0];
        if (first === 'if') depth++;
        if (first === 'fi' && depth-- === 0) break;
      }
      continue;
    }
    if (!CLOSERS.has(words[0]!) || after === '||' || after === '&&') return words[0] === 'exit' && words.length === 1;
    rest++;
  }
  return true;
}

// Whether a failure of the command at the index ends the text with a failure.
function counts(walk: Walk, index: number): boolean | null {
  const { after } = walk.commands[index]!;
  if (after === '||') {
    const next = walk.commands[index + 1];
    if (next === undefined) return null;
    const words = next.words.join(' ');
    if (FAILS.test(words)) return true;
    return /^(true|:|echo\b)/.test(words) && next.after !== '&&' ? false : null;
  }
  if (after === '|' || after === '&') return null;
  if (isLast(walk, after === '&&' ? index + 1 : index)) return true;
  return walk.errexit && after !== '&&' ? true : null;
}

// Whether what stands before the command in its list runs it each time.
function reached(walk: Walk, index: number): boolean {
  for (let i = index; walk.commands[i]!.before === '&&' || walk.commands[i]!.before === '||'; i--) {
    if (walk.commands[i]!.before === '||') return false;
    const earlier = walk.commands[i - 1];
    if (earlier === undefined || !/^(cd|export|\w+=)/.test(earlier.words[0]!)) return false;
  }
  return true;
}

function judged(walk: Walk, index: number, args: string[]): Read {
  const command = walk.commands[index]!;
  const unknown: Read = { state: 'unknown', line: lineOf(walk, command) };
  const { prefix } = walk.law;
  if (walk.folder === null) return unknown;
  if (walk.folder !== prefix) return prefix === '' || walk.folder.startsWith(`${prefix}/`) ? (prefix === '' ? NONE : unknown) : NONE;
  const counted = counts(walk, index);
  if (counted === false) return NONE;
  const negated = command.words[0] === '!' || command.words[0] === 'if' || command.words[0] === 'while';
  return counted === null || negated || walk.left !== null || !reached(walk, index) || !wholeCheck(args) ? unknown : RUNS;
}

function moved(folder: string | null, target: string | undefined): string | null {
  if (target === undefined) return null;
  const fromTop = /^\$(\(git rev-parse --show-toplevel\)|top|\{top\})(\/|$)/.exec(target);
  const rest = fromTop === null ? target : target.slice(fromTop[0].length);
  const start = fromTop === null ? folder : '';
  if (start === null || /[$`*?~]/.test(rest) || rest.startsWith('/')) return null;
  const joined = posix.normalize(posix.join(start === '' ? '.' : start, rest === '' ? '.' : rest)).replace(/\/$/, '');
  return joined === '.' ? '' : joined;
}

function lawTest(walk: Walk, words: string[]): boolean {
  const law = `${walk.law.prefix === '' ? '' : `${walk.law.prefix}/`}.lawcheck/law.yaml`;
  return words.join(' ') === `if [ -f ${law} ]` || words.join(' ') === `if test -f ${law}`;
}

function open(walk: Walk, kind: Block['kind'], words: string[]): void {
  walk.blocks.push({ kind, lawThere: kind === 'if' && lawTest(walk, words), found: [], branches: [], folder: walk.folder, errexit: walk.errexit });
}

// What a closed block says to the text around it.
function close(walk: Walk, command: Command, index: number): void {
  const block = walk.blocks.pop();
  if (block === undefined) return;
  const line = lineOf(walk, command);
  let read = best(block.found);
  if (block.kind === 'if') {
    const every = [...block.branches, read.state === 'runs'];
    const whole = block.lawThere ? every[0] === true : every.length > 1 && every.every(Boolean);
    if (block.lawThere && whole) read = RUNS;
    else if (!whole) read = doubted(read, line);
  }
  if (block.kind === 'other') read = doubted(read, line);
  if (block.kind === 'sub') {
    walk.folder = block.folder;
    walk.errexit = block.errexit;
  }
  if ((command.after === '||' || command.after === '&&' || command.after === '|' || command.after === '&') && counts(walk, index) !== true) read = doubted(read, line);
  top(walk).push(read);
}

function branch(walk: Walk): void {
  const block = walk.blocks.at(-1);
  if (block?.kind !== 'if') return;
  block.branches.push(best(block.found).state === 'runs');
  // A doubt of one branch stays; a sure call of one branch waits for the others.
  block.found = block.found.filter((read) => read.state !== 'none');
}

// The program of a command: a script of the project, a shell, or lawcheck itself.
function run(walk: Walk, index: number, words: string[]): void {
  const command = walk.commands[index]!;
  const [first = '', second, third] = words;
  if (isLawcheck(first)) {
    if (second === 'check') top(walk).push(judged(walk, index, words.slice(2)));
    return;
  }
  const line = lineOf(walk, command);
  if (/(^|\/)(ba|da|k|z)?sh$/.test(first) && second !== undefined && /^-[a-z]*c$/.test(second) && third !== undefined) {
    top(walk).push(within(walk, index, { text: third, errexit: second.includes('e') }));
    return;
  }
  const name = /^(npm|pnpm|yarn|bun)$/.test(first) ? (second === 'run' ? third : second) : undefined;
  if (name !== undefined && Object.hasOwn(walk.law.scripts, name) && !walk.seen.has(name)) {
    walk.seen.add(name);
    top(walk).push(within(walk, index, { text: walk.law.scripts[name]!, errexit: false }));
    return;
  }
  if (!SILENT.has(first) && words.some((word, at) => isLawcheck(word) && words[at + 1] === 'check')) top(walk).push({ state: 'unknown', line });
}

// A text that a command starts: what it says counts as the command itself does.
function within(walk: Walk, index: number, script: { text: string; errexit: boolean }): Read {
  const read = readScript({ ...script, folder: walk.folder }, walk.law, walk.seen);
  const command = walk.commands[index]!;
  if (read.state === 'none') return read;
  const line = lineOf(walk, command);
  const counted = counts(walk, index);
  if (counted === false) return NONE;
  return counted === true && walk.left === null && reached(walk, index) ? read : doubted(read, line);
}

function step(walk: Walk, index: number): void {
  const command = walk.commands[index]!;
  const [first = ''] = command.words;
  if (first === 'if') open(walk, 'if', command.words);
  else if (first === 'while' || first === 'until' || first === 'for') open(walk, command.words.join(' ').startsWith('while read') ? 'loop' : 'other', command.words);
  else if (first === 'case' || /\(\)$/.test(first)) open(walk, 'other', command.words);
  else if (first === '(') open(walk, 'sub', command.words);
  else if (first === '{') open(walk, 'group', command.words);
  if (first === 'else' || first === 'elif') branch(walk);
  if (CLOSERS.has(first)) {
    // The ) of a pattern of case closes no block.
    if (first !== ')' || walk.blocks.at(-1)?.kind === 'sub') close(walk, command, index);
    return;
  }
  const words = programOf(command.words.filter((word, at) => !(at === 0 && (word === 'if' || word === '!' || word === 'while'))));
  const [program = '', argument] = words;
  if (program === 'cd') walk.folder = moved(walk.folder, argument);
  else if (program === 'set') walk.errexit = /(^| )-[a-z]*e|-o errexit/.test(words.join(' ')) || (walk.errexit && !/(^| )\+[a-z]*e/.test(words.join(' ')));
  else if ((program === 'exit' && argument === '0') || (program === 'exit' && argument === undefined && !afterCheck(walk, index))) walk.left = lineOf(walk, command);
  else run(walk, index, words);
}

// A bare exit right after a check leaves with what the check said.
function afterCheck(walk: Walk, index: number): boolean {
  const earlier = walk.commands[index - 1];
  return earlier !== undefined && programOf(earlier.words).some(isLawcheck);
}

export function readScript(script: Script, law: Law, seen: Set<string> = new Set()): Read {
  const shebang = /^#!.*$/m.exec(script.text.split('\n')[0] ?? '')?.[0];
  if (shebang !== undefined && !/\b(ba|da|k|z)?sh\b/.test(shebang)) return /lawcheck/.test(script.text) ? { state: 'unknown', line: shebang } : NONE;
  const errexit = script.errexit || /\s-[a-z]*e/.test(shebang ?? '');
  const commands = commandsOf(tokensOf(script.text));
  const walk: Walk = { law, commands, lines: script.text.split('\n'), folder: script.folder, errexit, left: null, blocks: [], found: [], seen };
  commands.forEach((_, index) => step(walk, index));
  return best([...walk.found, ...walk.blocks.flatMap((block) => block.found.map((read) => doubted(read, script.text.trim())))]);
}
