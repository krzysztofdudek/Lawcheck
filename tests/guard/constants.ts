import { tokenize, type Token } from './source.ts';

export type Value =
  | { kind: 'number'; value: number }
  | { kind: 'list'; items: string[] }
  | { kind: 'records'; items: Array<{ [key: string]: string | string[] }> }
  | { kind: 'text'; value: string }
  | { kind: 'unreadable'; text: string };

export function readConstants(text: string): Map<string, Value> {
  const tokens = tokenize(text);
  const out = new Map<string, Value>();
  const strings = stringConstants(tokens);
  for (let k = 0; k + 3 < tokens.length; k++) {
    const eq = exportedAssignment(tokens, k);
    if (eq < 0) continue;
    const parsed = value(text, tokens, eq + 1, strings);
    flatten(tokens[k + 2]!.value, parsed.value, out);
    k = parsed.next - 1;
  }
  return out;
}

// What is left of the file once the exported constants whose values it reads are taken out: the code, which can raise a budget that no value shows, as a function that picks among the numbers does.
export function codeOf(text: string): string {
  const tokens = tokenize(text);
  const strings = stringConstants(tokens);
  const kept: string[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const next = readableEnd(text, tokens, k, strings);
    if (next >= 0) { k = next - 1; continue; }
    kept.push(`${tokens[k]!.type} ${tokens[k]!.value}`);
  }
  return kept.join('\n');
}

function exportedAssignment(tokens: Token[], k: number): number {
  const decl = tokens[k + 1];
  if (!isName(tokens[k], 'export') || decl?.type !== 'name' || !['const', 'let', 'var'].includes(decl.value) || tokens[k + 2]?.type !== 'name') return -1;
  let m = k + 3;
  if (isPunct(tokens[m], ':')) while (m < tokens.length && !isPunct(tokens[m], '=')) m++;
  return isPunct(tokens[m], '=') ? m : -1;
}

function readableEnd(text: string, tokens: Token[], k: number, strings: Map<string, string>): number {
  const eq = exportedAssignment(tokens, k);
  if (eq < 0) return -1;
  const parsed = value(text, tokens, eq + 1, strings);
  if (!readable(parsed.value)) return -1;
  return isPunct(tokens[parsed.next], ';') ? parsed.next + 1 : parsed.next;
}

function readable(tree: Tree): boolean {
  if (tree.kind === 'unreadable') return false;
  if (tree.kind === 'object') return tree.entries.every(([key, child]) => !key.startsWith('?') && readable(child));
  return true;
}

// A list may name a string constant of its own file in place of a literal, as PLATFORM_SKIPS names its shared reasons.
function stringConstants(tokens: Token[]): Map<string, string> {
  const out = new Map<string, string>();
  let depth = 0;
  for (let k = 0; k + 4 < tokens.length; k++) {
    const t = tokens[k]!;
    if (t.type === 'punct' && '([{'.includes(t.value)) depth++;
    else if (t.type === 'punct' && ')]}'.includes(t.value)) depth--;
    const literal = depth === 0 ? stringConstant(tokens, k) : undefined;
    if (literal !== undefined) out.set(tokens[k + 1]!.value, literal);
  }
  return out;
}

function stringConstant(tokens: Token[], k: number): string | undefined {
  if (!isName(tokens[k], 'const') || tokens[k + 1]?.type !== 'name' || !isPunct(tokens[k + 2], '=')) return undefined;
  const literal = tokens[k + 3];
  const closed = isPunct(tokens[k + 4], ';') || tokens[k + 4]?.type === 'name';
  return isLiteral(literal) && closed ? literal.value : undefined;
}

type Tree = Value | { kind: 'object'; entries: Array<[string, Tree]> };

function flatten(prefix: string, tree: Tree, out: Map<string, Value>): void {
  if (tree.kind === 'object') {
    for (const [key, child] of tree.entries) flatten(`${prefix}.${key}`, child, out);
    return;
  }
  out.set(prefix, tree);
}

function isPunct(t: Token | undefined, v: string): boolean {
  return t?.type === 'punct' && t.value === v;
}

function isName(t: Token | undefined, v: string): boolean {
  return t?.type === 'name' && t.value === v;
}

function isLiteral(t: Token | undefined): t is Extract<Token, { type: 'string' | 'template' }> {
  return t?.type === 'string' || (t?.type === 'template' && !t.dynamic);
}

const CLOSERS: { [open: string]: string } = { '<': '>', '[': ']', '{': '}', '(': ')' };
const CLOSING = Object.values(CLOSERS);

function bracketEnd(tokens: Token[], k: number): number {
  let depth = 0;
  for (let j = k; j < tokens.length; j++) {
    const u = tokens[j]!;
    if (u.type === 'punct' && u.value in CLOSERS) depth++;
    else if (u.type === 'punct' && CLOSING.includes(u.value) && !(u.value === '>' && isPunct(tokens[j - 1], '='))) depth--;
    if (depth === 0) return j;
  }
  return -1;
}

type TypeStep = { k: number; expectType: boolean } | 'unbalanced' | null;

function bracketStep(tokens: Token[], k: number): TypeStep {
  const j = bracketEnd(tokens, k);
  return j < 0 ? 'unbalanced' : { k: j + 1, expectType: false };
}

function joinStep(tokens: Token[], k: number): TypeStep {
  const t = tokens[k]!;
  if (isPunct(t, '.') && tokens[k + 1]?.type === 'name') return { k: k + 2, expectType: false };
  const lone = !isPunct(tokens[k - 1], t.value) && !isPunct(tokens[k + 1], t.value);
  if ((isPunct(t, '|') || isPunct(t, '&')) && lone) return { k: k + 1, expectType: true };
  return null;
}

function typeStep(tokens: Token[], k: number, expectType: boolean): TypeStep {
  const t = tokens[k];
  if (!t) return null;
  if (expectType && (t.type === 'name' || t.type === 'other' || isLiteral(t))) return { k: k + 1, expectType: false };
  if (t.type === 'punct' && t.value in CLOSERS && (expectType || t.value !== '(')) return bracketStep(tokens, k);
  return expectType ? null : joinStep(tokens, k);
}

// Skips the type after 'as' or 'satisfies', and nothing past it: a token that is no part of a type, such as the '||' of `0 as number || 90_000`, stays, so the value reads as unreadable.
function skipAsConst(tokens: Token[], at: number): number {
  if (!isName(tokens[at], 'as') && !isName(tokens[at], 'satisfies')) return at;
  let k = at + 1;
  let expectType = true;
  for (let step = typeStep(tokens, k, expectType); step !== null; step = typeStep(tokens, k, expectType)) {
    if (step === 'unbalanced') return k;
    ({ k, expectType } = step);
  }
  return expectType ? at : k;
}

function numberOf(raw: string): number | null {
  const clean = raw.replace(/_/g, '');
  if (!/^(0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|\d+(\.\d+)?([eE][-+]?\d+)?|\.\d+([eE][-+]?\d+)?)$/.test(clean)) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

type Parsed = { value: Tree; next: number };
type Fields = { [key: string]: string | string[] };

function finish({ text, tokens }: { text: string; tokens: Token[] }, at: number, k: number, v: Tree): Parsed {
  const after = skipAsConst(tokens, k);
  const stop = tokens[after];
  if (!stop || [';', ',', '}', ']'].some((p) => isPunct(stop, p)) || isName(stop, 'export')) return { value: v, next: after };
  let j = after;
  while (j < tokens.length && !isPunct(tokens[j], ';') && !isName(tokens[j], 'export')) j++;
  return { value: { kind: 'unreadable', text: text.slice(tokens[at]!.start, tokens[j - 1]!.end).trim() }, next: j };
}

function scalar(tokens: Token[], at: number, strings: Map<string, string>): { tree: Value; width: number } | null {
  const t = tokens[at]!;
  if (isPunct(t, '-') && tokens[at + 1]?.type === 'other') {
    const n = numberOf(tokens[at + 1]!.value);
    if (n !== null) return { tree: { kind: 'number', value: -n }, width: 2 };
  }
  const n = t.type === 'other' ? numberOf(t.value) : null;
  if (n !== null) return { tree: { kind: 'number', value: n }, width: 1 };
  if (isLiteral(t)) return { tree: { kind: 'text', value: t.value }, width: 1 };
  if (t.type === 'name' && strings.has(t.value)) return { tree: { kind: 'text', value: strings.get(t.value)! }, width: 1 };
  return null;
}

function value(text: string, tokens: Token[], at: number, strings: Map<string, string>): Parsed {
  if (!tokens[at]) return { value: { kind: 'unreadable', text: '' }, next: at };
  const s = scalar(tokens, at, strings);
  if (s) return finish({ text, tokens }, at, at + s.width, s.tree);
  const read = isPunct(tokens[at], '[') ? listValue : isPunct(tokens[at], '{') ? objectValue : null;
  if (!read) return finish({ text, tokens }, at, at, { kind: 'unreadable', text: '' });
  const { tree, close } = read(text, tokens, at, strings);
  return finish({ text, tokens }, at, close + 1, tree);
}

function recordOf(tree: Tree): Fields | null {
  if (tree.kind !== 'object') return null;
  const record: Fields = {};
  for (const [key, leaf] of tree.entries) {
    if (leaf.kind === 'text') record[key] = leaf.value;
    else if (leaf.kind === 'number') record[key] = String(leaf.value);
    else if (leaf.kind === 'list') record[key] = leaf.items;
    else return null;
  }
  return record;
}

function listValue(text: string, tokens: Token[], at: number, strings: Map<string, string>): { tree: Tree; close: number } {
  const items: string[] = [];
  const records: Fields[] = [];
  let k = at + 1;
  let readable = true;
  while (k < tokens.length && !isPunct(tokens[k], ']')) {
    const item = tokens[k]!;
    if (isPunct(item, '{')) {
      const child = value(text, tokens, k, strings);
      const record = recordOf(child.value);
      if (record === null) readable = false;
      records.push(record ?? {});
      k = child.next;
      continue;
    }
    if (isLiteral(item)) items.push(item.value);
    else if (!isPunct(item, ',')) readable = false;
    k++;
  }
  if (!readable || (items.length > 0 && records.length > 0)) return { tree: { kind: 'unreadable', text: text.slice(tokens[at]!.start, tokens[k]?.end ?? text.length) }, close: k };
  return { tree: records.length > 0 ? { kind: 'records', items: records } : { kind: 'list', items }, close: k };
}

function entryEnd(tokens: Token[], from: number): number {
  let depth = 0;
  let k = from;
  while (k < tokens.length && !(depth === 0 && (isPunct(tokens[k], ',') || isPunct(tokens[k], '}')))) {
    if (['{', '[', '('].some((p) => isPunct(tokens[k], p))) depth++;
    if (['}', ']', ')'].some((p) => isPunct(tokens[k], p))) depth--;
    k++;
  }
  return k;
}

function objectValue(text: string, tokens: Token[], at: number, strings: Map<string, string>): { tree: Tree; close: number } {
  const entries: Array<[string, Tree]> = [];
  let k = at + 1;
  while (k < tokens.length && !isPunct(tokens[k], '}')) {
    const key = tokens[k]!;
    if (isPunct(key, ',')) { k++; continue; }
    if ((key.type === 'name' || key.type === 'string' || key.type === 'other') && isPunct(tokens[k + 1], ':')) {
      const child = value(text, tokens, k + 2, strings);
      entries.push([key.value, child.value]);
      k = child.next;
      continue;
    }
    const end = entryEnd(tokens, k);
    entries.push([`?${k}`, { kind: 'unreadable', text: text.slice(key.start, tokens[end - 1]!.end) }]);
    k = end;
  }
  return { tree: { kind: 'object', entries }, close: k };
}
