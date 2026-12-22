import { comparePaths } from '../text/order.js';
import { present } from '../text/present.js';
import { splitLines } from '../text/lines.js';

export interface FileText {
  path: string;
  text: string;
}

export interface Move {
  from: string;
  to: string;
}

// Below this many shared lines that say something, two texts are alike by chance as often as not.
export const MIN_SHARED = 3;
// A line in more deleted files than this does not name a candidate. It keeps the work linear in the number of lines.
export const MAX_FILES_A_LINE = 50;
// The most deleted files an added one is compared with line by line.
export const MAX_CANDIDATES = 8;

const SAYS_SOMETHING = /[\p{L}\p{N}]/u;
// The comments and blank lines a file starts with: a licence header is alike in files that share nothing else.
const HEADER_LINE = /^\s*(?:$|\/\/|--(?:\s|$)|#(?:[\s!#]|$)|;|%|<\?(?:php|xml)\b|<!doctype\b)/iu;
const HEADER_BLOCKS: readonly (readonly [RegExp, string])[] = [
  [/^\s*\/\*/, '*/'],
  [/^\s*<!--/, '-->'],
  [/^\s*[ru]?"""/i, '"""'],
  [/^\s*[ru]?'''/i, "'''"],
  [/^\s*\(\*/, '*)'],
  [/^\s*\{-/, '-}'],
  [/^\s*<#/, '#>'],
];

// What the comparison needs of a file in place of its text, so that whoever reads the texts lets each go before the next.
export interface FileLines {
  path: string;
  name: string;
  // The name with the folder it stands in, which a move of a whole folder keeps.
  tail: string;
  // One value for one text, whatever ends its lines, or null for a text that is blank.
  whole: string | null;
  // A number for each line that says something and for its occurrence, in ascending order, so that equal lines count as often as they stand.
  tokens: Float64Array;
}

interface Pair extends Move {
  shared: number;
  longer: number;
  // 2 for the same folder and name, 1 for the same name, else 0.
  kept: number;
}

function blockEnd(lines: string[], at: number): number {
  const line = present(lines[at]);
  for (const [opens, closes] of HEADER_BLOCKS) {
    const opened = opens.exec(line);
    if (opened === null) continue;
    if (line.includes(closes, opened[0].length)) return at;
    const end = lines.findIndex((other, index) => index > at && other.includes(closes));
    return end < 0 ? lines.length : end;
  }
  return -1;
}

function headerLength(lines: string[]): number {
  let at = 0;
  while (at < lines.length) {
    const end = HEADER_LINE.test(present(lines[at])) ? at : blockEnd(lines, at);
    if (end < 0) break;
    at = end + 1;
  }
  return at;
}

// 53 bits, the most a number holds exactly. Two lines that met on one number would count as one shared line, which among millions of lines is not expected once, so a hash of node:crypto, which this layer may not import, would add nothing.
function hashOf(text: string): number {
  let high = 0xdeadbeef;
  let low = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    high = Math.imul(high ^ unit, 0x9e3779b1);
    low = Math.imul(low ^ unit, 0x5f356495);
  }
  high = Math.imul(high ^ (high >>> 16), 0x85ebca6b) ^ Math.imul(low ^ (low >>> 13), 0xc2b2ae35);
  low = Math.imul(low ^ (low >>> 16), 0x85ebca6b) ^ Math.imul(high ^ (high >>> 13), 0xc2b2ae35);
  return (low & 0x1fffff) * 0x100000000 + (high >>> 0);
}

function tokensOf(lines: string[]): Float64Array {
  const seen = new Map<string, number>();
  const tokens: number[] = [];
  for (const line of lines.slice(headerLength(lines))) {
    const said = line.trimEnd();
    if (!SAYS_SOMETHING.test(said)) continue;
    const nth = (seen.get(said) ?? 0) + 1;
    seen.set(said, nth);
    tokens.push(hashOf(`${nth}\n${said}`));
  }
  return Float64Array.from(new Set(tokens)).sort();
}

const fingerprintOf = (text: string): string => `${text.length} ${hashOf(text)}`;

export function linesOf({ path, text }: FileText): FileLines {
  const lines = splitLines(text);
  const parts = path.split('/');
  const whole = text.trim() === '' ? null : fingerprintOf(lines.join('\n'));
  return { path, name: parts.slice(-1).join('/'), tail: parts.slice(-2).join('/'), whole, tokens: tokensOf(lines) };
}

const inPathOrder = (a: FileLines, b: FileLines): number => comparePaths(a.path, b.path);

function groupedBy<K, V>(items: readonly V[], keyOf: (item: V) => K): Map<K, V[]> {
  const lists = new Map<K, V[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = lists.get(key);
    if (list === undefined) lists.set(key, [item]);
    else list.push(item);
  }
  return lists;
}

// What two exact copies have in common, asked in this order; null is nothing. The last asks for enough text to be no chance.
const SAME_IN_TURN: readonly ((file: FileLines) => string | null)[] = [
  (file) => file.tail,
  (file) => file.name,
  (file) => (file.tokens.length >= MIN_SHARED ? 'enough' : null),
];

interface Copies {
  files: FileLines[];
  sources: FileLines[];
}

// Pairs the copies that have the same in common, and gives back those left.
function pairCopies({ files, sources }: Copies, alike: (file: FileLines) => string | null, moves: Move[]): Copies {
  const waiting = groupedBy(sources, alike);
  const rest: FileLines[] = [];
  for (const file of files) {
    const same = alike(file);
    const source = same === null ? undefined : waiting.get(same)?.shift();
    if (source === undefined) rest.push(file);
    else moves.push({ from: source.path, to: file.path });
  }
  return { files: rest, sources: [...waiting.values()].flat().sort(inPathOrder) };
}

// A copy that keeps every line moved, when it keeps its name too or holds enough to be no chance.
function exactMoves(added: FileLines[], deleted: FileLines[]): Move[] {
  const copies = groupedBy(deleted.filter((file) => file.whole !== null), (file) => file.whole);
  const moves: Move[] = [];
  for (const [whole, files] of groupedBy(added, (file) => file.whole)) {
    let left: Copies = { files, sources: copies.get(whole) ?? [] };
    for (const alike of SAME_IN_TURN) if (left.sources.length > 0) left = pairCopies(left, alike, moves);
  }
  return moves;
}

const halfAtLeast = (a: number, b: number): boolean => Math.min(a, b) * 2 >= Math.max(a, b);

interface Index {
  // The file that holds a line, or the files, since a list for each of millions of lines is most of the memory.
  holding: Map<number, FileLines | FileLines[]>;
  named: Map<string, FileLines[]>;
  tailed: Map<string, FileLines[]>;
}

const keptOf = (file: FileLines, source: FileLines): number => Number(source.name === file.name) + Number(source.tail === file.tail);

const holdersOf = (holders: FileLines | FileLines[] | undefined): FileLines[] =>
  holders === undefined ? [] : Array.isArray(holders) ? holders : [holders];

// A pair that shares half of the longer text shares one of any more than half of the added one's lines, so only its rarest lines are asked for.
function candidatesFor(file: FileLines, { holding, named, tailed }: Index): FileLines[] {
  const size = file.tokens.length;
  const counted = Array.from(file.tokens, (token) => ({ token, holders: holdersOf(holding.get(token)) }));
  const rarest = counted.sort((a, b) => a.holders.length - b.holders.length || a.token - b.token);
  const hits = new Map<FileLines, number>();
  for (const { holders } of rarest.slice(0, size - Math.ceil(size / 2) + 1)) {
    if (holders.length > MAX_FILES_A_LINE) continue;
    for (const source of holders) hits.set(source, (hits.get(source) ?? 0) + 1);
  }
  const alikeByPath = [...(tailed.get(file.tail) ?? []).slice(0, MAX_CANDIDATES), ...(named.get(file.name) ?? []).slice(0, MAX_CANDIDATES)];
  for (const source of alikeByPath) hits.set(source, hits.get(source) ?? 0);
  return [...hits]
    .filter(([source]) => halfAtLeast(file.tokens.length, source.tokens.length))
    .sort(([a, x], [b, y]) => keptOf(file, b) - keptOf(file, a) || y - x || inPathOrder(a, b))
    .slice(0, MAX_CANDIDATES)
    .map(([source]) => source);
}

function sharedOf(a: Float64Array, b: Float64Array): number {
  let shared = 0;
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const difference = present(a[i]) - present(b[j]);
    if (difference === 0) shared++;
    if (difference <= 0) i++;
    if (difference >= 0) j++;
  }
  return shared;
}

function pairOf(file: FileLines, source: FileLines): Pair | null {
  const shared = sharedOf(file.tokens, source.tokens);
  const longer = Math.max(file.tokens.length, source.tokens.length);
  if (shared < MIN_SHARED || shared * 2 < longer) return null;
  return { from: source.path, to: file.path, shared, longer, kept: keptOf(file, source) };
}

const closest = (a: Pair, b: Pair): number =>
  b.shared * a.longer - a.shared * b.longer ||
  b.kept - a.kept ||
  b.shared - a.shared ||
  comparePaths(a.to, b.to) ||
  comparePaths(a.from, b.from);

function alikeMoves(added: FileLines[], deleted: FileLines[]): Move[] {
  const holding = new Map<number, FileLines | FileLines[]>();
  for (const source of deleted) {
    for (const token of source.tokens) {
      const holders = holding.get(token);
      if (Array.isArray(holders)) holders.push(source);
      else holding.set(token, holders === undefined ? source : [holders, source]);
    }
  }
  const index: Index = { holding, named: groupedBy(deleted, (file) => file.name), tailed: groupedBy(deleted, (file) => file.tail) };
  const pairs: Pair[] = [];
  for (const file of added) {
    if (file.tokens.length < MIN_SHARED) continue;
    for (const source of candidatesFor(file, index)) {
      const pair = pairOf(file, source);
      if (pair !== null) pairs.push(pair);
    }
  }
  const used = new Set<string>();
  const taken = new Set<string>();
  const moves: Move[] = [];
  for (const { from, to } of pairs.sort(closest)) {
    if (used.has(from) || taken.has(to)) continue;
    used.add(from);
    taken.add(to);
    moves.push({ from, to });
  }
  return moves;
}

// Says which added file is a deleted one that moved: each takes part in one move at most. The answer is ordered by the new path.
export function movedFiles(added: readonly FileLines[], deleted: readonly FileLines[]): Move[] {
  const now = [...added].sort(inPathOrder);
  const gone = [...deleted].sort(inPathOrder);
  const exact = exactMoves(now, gone);
  const movedTo = new Set(exact.map((move) => move.to));
  const movedFrom = new Set(exact.map((move) => move.from));
  const alike = alikeMoves(now.filter((file) => !movedTo.has(file.path)), gone.filter((file) => !movedFrom.has(file.path)));
  return [...exact, ...alike].sort((a, b) => comparePaths(a.to, b.to));
}
