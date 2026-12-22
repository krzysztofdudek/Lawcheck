import { count } from '../text/numbers.js';
import { present } from '../text/present.js';

const MOST_WRITTEN_OUT = 256;
// Past this the count is said as a bound, since the product of many braces has more digits than anybody reads.
const MOST_COUNTED = 1_000_000;
const BRACE = /(\{[^{}]*\})/;

export function patternProblem(pattern: string): string | null {
  if (pattern === '') return 'is empty';
  const body = pattern.startsWith('!') ? pattern.slice(1) : pattern;
  if (body === '') return "is '!' alone";
  return braceProblem(body) ?? writtenProblem(body);
}

function braceProblem(body: string): string | null {
  let open = false;
  let length = 0;
  for (const ch of body) {
    if (ch === '{') {
      if (open) return 'nests a brace';
      open = true;
      length = 0;
    } else if (ch === '}') {
      if (!open) return 'closes a brace it never opened';
      if (length === 0) return 'holds an empty alternative';
      open = false;
    } else if (open && ch === ',') {
      if (length === 0) return 'holds an empty alternative';
      length = 0;
    } else if (open) {
      length++;
    }
  }
  return open ? 'leaves a brace unclosed' : null;
}

// The alternatives of each part of the pattern, or null when no brace holds a '/' or a '**'. The other braces are matched inside their segment, so however many of them there are, nothing is written out.
function crossingParts(body: string): string[][] | null {
  const parts = body.split(BRACE);
  if (!parts.some((part, index) => index % 2 === 1 && (part.includes('/') || part.includes('**')))) return null;
  return parts.map((part, index) => (index % 2 === 1 ? part.slice(1, -1).split(',') : [part]));
}

// With a mark at each edge of a brace, a '**' that two '*' make across an edge can be told from one that was written.
const EDGE = '\0';

function writtenOut(body: string, edge = ''): string[] {
  const parts = crossingParts(body);
  if (parts === null) return [body];
  const joined = (start: string, alternatives: string[]) => alternatives.map((alternative) => start + edge + alternative);
  return parts.reduce((starts, alternatives) => starts.flatMap((start) => joined(start, alternatives)), ['']);
}

function writtenProblem(body: string): string | null {
  const total = (crossingParts(body) ?? []).reduce((product, alternatives) => product * alternatives.length, 1);
  const said = total > MOST_COUNTED ? `more than ${count(MOST_COUNTED)}` : count(total);
  if (total > MOST_WRITTEN_OUT) return `writes out ${said} patterns, more than the ${MOST_WRITTEN_OUT} one pattern may`;
  for (const marked of writtenOut(body, EDGE)) {
    const problem = segmentProblem(marked.replaceAll(EDGE, ''));
    if (problem !== null) return problem;
    const joined = marked.split('/').some((segment) => !segment.includes('**') && segment.replaceAll(EDGE, '') === '**');
    if (joined) return 'makes a ** of two * that meet at the edge of a brace';
  }
  return null;
}

function segmentProblem(body: string): string | null {
  for (const segment of body.split('/')) {
    if (segment === '') return 'holds an empty segment';
    if (segment === '.' || segment === '..') return `holds the segment '${segment}'`;
    if (segment !== '**' && segment.includes('**')) return 'holds ** beside other characters in one segment';
  }
  return null;
}

const EPSILON = 0;
const CHARACTER = 1;
const NOT_SLASH = 2;
const ANY = 3;
const MATCH = 4;
const SLASH = 0x2f;
// The states a matcher keeps between paths; past this many it starts afresh, so memory stays bounded whatever the paths.
const MOST_STATES = 4096;

class Automaton {
  readonly kinds: number[] = [];
  readonly points: number[] = [];
  readonly outs: number[][] = [];

  add(kind: number, point = 0): number {
    this.kinds.push(kind);
    this.points.push(point);
    this.outs.push([]);
    return this.kinds.length - 1;
  }

  link(from: number, to: number): void {
    present(this.outs[from]).push(to);
  }

  step(tail: number, kind: number, point = 0): number {
    const state = this.add(kind, point);
    this.link(tail, state);
    const next = this.add(EPSILON);
    this.link(state, next);
    return next;
  }
}

function segmentStates(nfa: Automaton, tail: number, segment: string): number {
  let open = false;
  let branchStart = tail;
  let end = -1;
  for (const ch of segment) {
    if (ch === '{') {
      open = true;
      branchStart = tail;
      end = nfa.add(EPSILON);
    } else if (ch === '}' && open) {
      nfa.link(tail, end);
      tail = end;
      open = false;
    } else if (ch === ',' && open) {
      nfa.link(tail, end);
      tail = branchStart;
    } else if (ch === '*') {
      const loop = nfa.add(EPSILON);
      nfa.link(tail, loop);
      const any = nfa.add(NOT_SLASH);
      nfa.link(loop, any);
      nfa.link(any, loop);
      tail = loop;
    } else if (ch === '?') {
      tail = nfa.step(tail, NOT_SLASH);
    } else {
      tail = nfa.step(tail, CHARACTER, present(ch.codePointAt(0)));
    }
  }
  return tail;
}

function anySegments(nfa: Automaton, tail: number): number {
  const any = nfa.add(ANY);
  nfa.link(tail, any);
  const after = nfa.add(EPSILON);
  nfa.link(any, after);
  nfa.link(after, any);
  return after;
}

function anyFolders(nfa: Automaton, tail: number): number {
  const start = nfa.add(EPSILON);
  nfa.link(tail, start);
  const first = nfa.add(NOT_SLASH);
  nfa.link(start, first);
  const inName = nfa.add(EPSILON);
  nfa.link(first, inName);
  const more = nfa.add(NOT_SLASH);
  nfa.link(inName, more);
  nfa.link(more, inName);
  const slash = nfa.add(CHARACTER, SLASH);
  nfa.link(inName, slash);
  nfa.link(slash, start);
  return start;
}

function addPattern(nfa: Automaton, start: number, pattern: string): void {
  let tail = start;
  const segments = pattern.split('/');
  segments.forEach((segment, index) => {
    const last = index === segments.length - 1;
    if (segment === '**') {
      tail = last ? anySegments(nfa, tail) : anyFolders(nfa, tail);
    } else {
      tail = segmentStates(nfa, tail, segment);
      if (!last) tail = nfa.step(tail, CHARACTER, SLASH);
    }
  });
  nfa.link(tail, nfa.add(MATCH));
}

function build(pattern: string): Automaton {
  const nfa = new Automaton();
  const start = nfa.add(EPSILON);
  for (const written of writtenOut(pattern)) {
    const branch = nfa.add(EPSILON);
    nfa.link(start, branch);
    addPattern(nfa, branch, written);
  }
  return nfa;
}

function columnsOf(nfa: Automaton): Map<number, number> {
  const columns = new Map<number, number>([[SLASH, 1]]);
  nfa.kinds.forEach((kind, state) => {
    const point = present(nfa.points[state]);
    if (kind === CHARACTER && !columns.has(point)) columns.set(point, columns.size + 1);
  });
  return columns;
}

function leadingStates(nfa: Automaton): Uint8Array {
  const leads = new Uint8Array(nfa.kinds.length);
  const back: number[][] = nfa.kinds.map(() => []);
  nfa.outs.forEach((outs, state) => outs.forEach((next) => present(back[next]).push(state)));
  const queue = nfa.kinds.flatMap((kind, state) => (kind === MATCH ? [state] : []));
  for (const state of queue) leads[state] = 1;
  while (queue.length > 0) {
    for (const before of present(back[present(queue.pop())])) {
      if (leads[before] === 1) continue;
      leads[before] = 1;
      queue.push(before);
    }
  }
  return leads;
}

function takes(nfa: Automaton, state: number, point: number): boolean {
  const kind = nfa.kinds[state];
  return kind === ANY || (kind === NOT_SLASH && point !== SLASH) || (kind === CHARACTER && nfa.points[state] === point);
}

export interface Pattern {
  test(path: string): boolean;
  // True also for a folder no pattern matches itself, when a path below it can match.
  reaches(prefix: string): boolean;
}

// A pattern runs as an automaton over the path's code points, built into a deterministic one as paths need it, so a match costs time linear in the path whatever the pattern holds; a backtracking regular expression costs a power of the path's length for a segment like *a*a*a*b.
class Matcher implements Pattern {
  private readonly columns: Map<number, number>;
  private readonly leads: Uint8Array;
  private readonly mark: Int32Array;
  private generation = 0;
  private sets: number[][] = [];
  private accepting: boolean[] = [];
  private ids = new Map<string, number>();
  private moves: Int32Array[] = [];

  constructor(private readonly nfa: Automaton) {
    this.columns = columnsOf(nfa);
    this.leads = leadingStates(nfa);
    this.mark = new Int32Array(nfa.kinds.length);
    this.reset();
  }

  test(path: string): boolean {
    const at = this.run(path);
    return at !== null && present(this.accepting[at]);
  }

  reaches(prefix: string): boolean {
    const at = this.run(prefix);
    return at !== null && present(this.sets[at]).some((state) => this.leads[state] === 1);
  }

  private reset(): void {
    this.sets = [];
    this.accepting = [];
    this.ids = new Map();
    this.moves = [];
    this.intern(this.close([0]));
  }

  private close(seeds: number[]): number[] {
    this.generation++;
    const out: number[] = [];
    const stack = [...seeds];
    while (stack.length > 0) {
      const state = present(stack.pop());
      if (this.mark[state] === this.generation) continue;
      this.mark[state] = this.generation;
      if (this.nfa.kinds[state] === EPSILON) for (const next of present(this.nfa.outs[state])) stack.push(next);
      else out.push(state);
    }
    return out.sort((a, b) => a - b);
  }

  private intern(set: number[]): number {
    const key = set.join(',');
    const known = this.ids.get(key);
    if (known !== undefined) return known;
    const id = this.sets.length;
    this.ids.set(key, id);
    this.sets.push(set);
    this.accepting.push(set.some((state) => this.nfa.kinds[state] === MATCH));
    this.moves.push(new Int32Array(this.columns.size + 1).fill(-1));
    return id;
  }

  private move(from: number, point: number, column: number): number {
    const seeds: number[] = [];
    for (const state of present(this.sets[from])) if (takes(this.nfa, state, point)) seeds.push(...present(this.nfa.outs[state]));
    const to = this.intern(this.close(seeds));
    present(this.moves[from])[column] = to;
    return to;
  }

  private run(path: string): number | null {
    if (this.sets.length > MOST_STATES) this.reset();
    let at = 0;
    for (const ch of path) {
      const point = present(ch.codePointAt(0));
      const column = this.columns.get(point) ?? 0;
      const known = present(present(this.moves[at])[column]);
      at = known >= 0 ? known : this.move(at, point, column);
      if (present(this.sets[at]).length === 0) return null;
    }
    return at;
  }
}

export function compilePattern(pattern: string): Pattern {
  return new Matcher(build(pattern));
}

export function compileList(patterns: string[]): (path: string) => boolean {
  const plain: Pattern[] = [];
  const excluded: Pattern[] = [];
  for (const pattern of patterns) {
    if (pattern.startsWith('!')) excluded.push(compilePattern(pattern.slice(1)));
    else plain.push(compilePattern(pattern));
  }
  return (path) => plain.some((p) => p.test(path)) && !excluded.some((p) => p.test(path));
}
