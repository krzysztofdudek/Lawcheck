import { shellTokens } from './shell-words.js';
import type { Token } from './shell-words.js';

// The commands of a shell text in order, and what the operators around one say of when it runs and what its failure does.
export interface Command {
  words: string[];
  // The operator before and after it.
  before: string;
  after: string;
  line: number;
}

interface Splitting {
  out: Command[];
  words: string[];
  before: string;
  line: number;
}

const CLOSING = /^(fi|done|esac|\}|\))$/;

const first = (command: Command | undefined): string => command?.words[0] ?? '';

function end(split: Splitting, after: string): void {
  if (split.words.length > 0) split.out.push({ words: split.words, before: split.before, after, line: split.line });
  split.words = [];
}

function operator(split: Splitting, token: Token): void {
  if (token.text === '(' || token.text === ')') {
    end(split, ';');
    split.out.push({ words: [token.text], before: split.before, after: ';', line: token.line });
    split.before = ';';
    return;
  }
  // A line break after && or || goes on with the same list.
  if (token.text === '\n' && split.words.length === 0 && ['&&', '||', '|'].includes(split.before)) return;
  const last = split.out.at(-1);
  if (split.words.length === 0 && last !== undefined && CLOSING.test(first(last))) last.after = token.text;
  end(split, token.text);
  split.before = token.text;
}

export function shellCommands(text: string): Command[] {
  const tokens = shellTokens(text);
  const split: Splitting = { out: [], words: [], before: '\n', line: 0 };
  for (let at = 0; at < tokens.length; at++) {
    const token = tokens[at];
    if (token === undefined) break;
    // name() opens a function, which is one word here.
    if (token.op && token.text === '(' && split.words.length === 1 && tokens[at + 1]?.text === ')') {
      split.words = [`${split.words.join('')}()`];
      at++;
    } else if (token.op) operator(split, token);
    else {
      if (split.words.length === 0) split.line = token.line;
      split.words.push(token.text);
    }
  }
  end(split, '\n');
  return split.out;
}

// The index of the fi that ends the if whose other branch starts at from.
function fiAfter(commands: Command[], from: number): number {
  let depth = 0;
  for (let at = from; at < commands.length; at++) {
    const word = first(commands[at]);
    if (word === 'if') depth++;
    if (word === 'fi' && depth-- === 0) return at;
  }
  return commands.length;
}

// Whether nothing but closing words stands after the command, so its exit is the exit of the text.
function isLast(commands: Command[], index: number): boolean {
  let at = index + 1;
  while (at < commands.length) {
    const command = commands[at];
    const word = first(command);
    // The other branch of the same if does not run after this one.
    if (word === 'else' || word === 'elif') at = fiAfter(commands, at);
    else if (!CLOSING.test(word) || command?.after === '||' || command?.after === '&&') return word === 'exit' && command?.words.length === 1;
    else at++;
  }
  return true;
}

const FAILS = /^(exit|return)( ([1-9]\d*|\$\?))?$|^false$/;

// What the command after || makes of a failure.
function handled(next: Command | undefined): boolean | null {
  if (next === undefined) return null;
  const words = next.words.join(' ');
  if (FAILS.test(words)) return true;
  return /^(true|:|echo\b)/.test(words) && next.after !== '&&' ? false : null;
}

// Whether a failure of the command at the index ends the text with a failure; null when that cannot be told.
export function failureCounts(commands: Command[], index: number, errexit: boolean): boolean | null {
  const after = commands[index]?.after;
  if (after === '||') return handled(commands[index + 1]);
  if (after === '|' || after === '&') return null;
  if (isLast(commands, after === '&&' ? index + 1 : index)) return true;
  return errexit && after !== '&&' ? true : null;
}

// Whether what stands before the command in its list runs it each time.
export function reached(commands: Command[], index: number): boolean {
  for (let at = index; commands[at]?.before === '&&' || commands[at]?.before === '||'; at--) {
    if (commands[at]?.before === '||' || !/^(cd|export|\w+=)/.test(first(commands[at - 1]))) return false;
  }
  return true;
}

export const isLawcheck = (word: string): boolean => /(^|\/)lawcheck(@[\w.^~-]+)?(\.cmd)?$/.test(word);

const WRAPPERS = new Set(['exec', 'time', 'env', 'command', 'then', 'do', 'else', '{']);

function flagless(words: string[]): string[] {
  const start = words.findIndex((word) => !/^(--no-install|--no|--yes|-y|--)$/.test(word));
  return start < 0 ? [] : words.slice(start);
}

// How many words at the front only start the program that follows: 0 when the first word is the program.
function starting([word = '', second = '']: string[]): number {
  if (WRAPPERS.has(word) || /^\w+=/.test(word) || word === 'npx' || word === 'bunx') return 1;
  if (word === 'pnpm' || word === 'yarn') return second === 'exec' || second === 'dlx' ? 2 : isLawcheck(second) ? 1 : 0;
  return (word === 'npm' && second === 'exec') || (word === 'bun' && second === 'x') ? 2 : 0;
}

// The words from the program on, with what starts it taken off: assignments, npx and the like.
export function programOf(words: string[]): string[] {
  const taken = starting(words);
  return taken === 0 ? words : programOf(flagless(words.slice(taken)));
}
