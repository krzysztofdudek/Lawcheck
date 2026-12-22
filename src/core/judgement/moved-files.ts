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
// The comment and blank lines a file starts with: a licence header is alike in files that share nothing else.
const HEADER = /^\s*(?:$|\/\/|\/\*|\*|<!--|-->|--(?:\s|$)|#(?:\s|!|$))/u;

interface Read {
  path: string;
  name: string;
  // The name with the folder it stands in, which a move of a whole folder keeps.
  tail: string;
  lines: string;
  // Each line that says something, numbered by its occurrence, so that a set of them counts equal lines.
  tokens: Set<string>;
}

interface Pair extends Move {
  shared: number;
  longer: number;
  // 2 for the same folder and name, 1 for the same name, else 0.
  kept: number;
}

function tokensOf(lines: string[]): Set<string> {
  let start = 0;
  while (start < lines.length && HEADER.test(present(lines[start]))) start++;
  const seen = new Map<string, number>();
  const tokens = new Set<string>();
  for (const line of lines.slice(start)) {
    const said = line.trimEnd();
    if (!SAYS_SOMETHING.test(said)) continue;
    const nth = (seen.get(said) ?? 0) + 1;
    seen.set(said, nth);
    tokens.add(`${nth}\n${said}`);
  }
  return tokens;
}

function read({ path, text }: FileText): Read {
  const lines = splitLines(text);
  const parts = path.split('/');
  return { path, name: parts.slice(-1).join('/'), tail: parts.slice(-2).join('/'), lines: lines.join('\n'), tokens: tokensOf(lines) };
}

const inPathOrder = (a: Read, b: Read): number => comparePaths(a.path, b.path);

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

// A copy that keeps every line moved, when it keeps its name too or holds enough to be no chance.
function exactMoves(added: Read[], deleted: Read[]): Move[] {
  const copies = groupedBy(deleted.filter((file) => file.lines.trim() !== ''), (file) => file.lines);
  const moves: Move[] = [];
  for (const [text, group] of groupedBy(added, (file) => file.lines)) {
    const sources = copies.get(text) ?? [];
    const sameName = groupedBy(sources, (file) => file.name);
    const taken = new Set<Read>();
    const rest: Read[] = [];
    for (const file of group) {
      const source = sameName.get(file.name)?.shift();
      if (source === undefined) rest.push(file);
      else {
        taken.add(source);
        moves.push({ from: source.path, to: file.path });
      }
    }
    const others = sources.filter((source) => !taken.has(source));
    rest.slice(0, others.length).forEach((file, i) => {
      if (file.tokens.size >= MIN_SHARED) moves.push({ from: present(others[i]).path, to: file.path });
    });
  }
  return moves;
}

const halfAtLeast = (a: number, b: number): boolean => Math.min(a, b) * 2 >= Math.max(a, b);

interface Index {
  holding: Map<string, Read[]>;
  named: Map<string, Read[]>;
  tailed: Map<string, Read[]>;
}

const keptOf = (file: Read, source: Read): number => Number(source.name === file.name) + Number(source.tail === file.tail);

// A pair that shares half of the longer text shares one of any more than half of the added one's lines, so only its rarest lines are
// asked for.
function candidatesFor(file: Read, { holding, named, tailed }: Index): Read[] {
  const count = (token: string): number => holding.get(token)?.length ?? 0;
  const rarest = [...file.tokens].sort((a, b) => count(a) - count(b) || comparePaths(a, b));
  const hits = new Map<Read, number>();
  for (const token of rarest.slice(0, file.tokens.size - Math.ceil(file.tokens.size / 2) + 1)) {
    const holders = holding.get(token);
    if (holders === undefined || holders.length > MAX_FILES_A_LINE) continue;
    for (const source of holders) hits.set(source, (hits.get(source) ?? 0) + 1);
  }
  const alikeByPath = [...(tailed.get(file.tail) ?? []).slice(0, MAX_CANDIDATES), ...(named.get(file.name) ?? []).slice(0, MAX_CANDIDATES)];
  for (const source of alikeByPath) hits.set(source, hits.get(source) ?? 0);
  return [...hits]
    .filter(([source]) => halfAtLeast(file.tokens.size, source.tokens.size))
    .sort(([a, x], [b, y]) => keptOf(file, b) - keptOf(file, a) || y - x || inPathOrder(a, b))
    .slice(0, MAX_CANDIDATES)
    .map(([source]) => source);
}

function pairOf(file: Read, source: Read): Pair | null {
  let shared = 0;
  for (const token of file.tokens) if (source.tokens.has(token)) shared++;
  const longer = Math.max(file.tokens.size, source.tokens.size);
  if (shared < MIN_SHARED || shared * 2 < longer) return null;
  return { from: source.path, to: file.path, shared, longer, kept: keptOf(file, source) };
}

const closest = (a: Pair, b: Pair): number =>
  b.shared * a.longer - a.shared * b.longer ||
  b.kept - a.kept ||
  b.shared - a.shared ||
  comparePaths(a.to, b.to) ||
  comparePaths(a.from, b.from);

function alikeMoves(added: Read[], deleted: Read[]): Move[] {
  const holding = new Map<string, Read[]>();
  for (const source of deleted) {
    for (const token of source.tokens) {
      const list = holding.get(token);
      if (list === undefined) holding.set(token, [source]);
      else list.push(source);
    }
  }
  const index: Index = { holding, named: groupedBy(deleted, (file) => file.name), tailed: groupedBy(deleted, (file) => file.tail) };
  const pairs: Pair[] = [];
  for (const file of added) {
    if (file.tokens.size < MIN_SHARED) continue;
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
export function movedFiles(added: readonly FileText[], deleted: readonly FileText[]): Move[] {
  const now = added.map(read).sort(inPathOrder);
  const gone = deleted.map(read).sort(inPathOrder);
  const exact = exactMoves(now, gone);
  const movedTo = new Set(exact.map((move) => move.to));
  const movedFrom = new Set(exact.map((move) => move.from));
  const alike = alikeMoves(now.filter((file) => !movedTo.has(file.path)), gone.filter((file) => !movedFrom.has(file.path)));
  return [...exact, ...alike].sort((a, b) => comparePaths(a.to, b.to));
}
