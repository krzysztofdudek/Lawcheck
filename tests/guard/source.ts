export type Token =
  | { type: 'name'; value: string; line: number; start: number; end: number }
  | { type: 'string'; value: string; line: number; start: number; end: number }
  | { type: 'template'; value: string; dynamic: boolean; line: number; start: number; end: number }
  | { type: 'punct'; value: string; line: number; start: number; end: number }
  | { type: 'other'; value: string; line: number; start: number; end: number };

const REGEX_BEFORE = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await', 'instanceof']);

function regexAllowed(tokens: Token[]): boolean {
  const last = tokens[tokens.length - 1];
  if (!last) return true;
  if (last.type === 'name') return REGEX_BEFORE.has(last.value);
  if (last.type === 'punct') return !(last.value === ')' || last.value === ']' || last.value === '}');
  return false;
}

function countLines(text: string, from: number, to: number): number {
  let n = 0;
  for (let k = from; k < to; k++) if (text[k] === '\n') n++;
  return n;
}

function commentEnd(text: string, at: number): number {
  if (text[at] !== '/') return -1;
  if (text[at + 1] === '/') {
    const end = text.indexOf('\n', at);
    return end === -1 ? text.length : end;
  }
  if (text[at + 1] !== '*') return -1;
  const end = text.indexOf('*/', at + 2);
  return end === -1 ? text.length : end + 2;
}

function nameEnd(text: string, at: number): number {
  let j = at + 1;
  while (j < text.length && /[\w$]/.test(text[j]!)) j++;
  return j;
}

function numberEnd(text: string, at: number): number {
  let j = at + 1;
  while (j < text.length && /[\w.]/.test(text[j]!)) {
    if ((text[j] === 'e' || text[j] === 'E') && (text[j + 1] === '-' || text[j + 1] === '+')) j++;
    j++;
  }
  return j;
}

function readToken(text: string, at: number, line: number, regexOk: boolean): Token {
  const c = text[at]!;
  if (c === '"' || c === "'") {
    const { end, value } = readQuoted(text, at);
    return { type: 'string', value, line, start: at, end };
  }
  if (c === '`') {
    const { end, value, dynamic } = readTemplate(text, at + 1);
    return { type: 'template', value, dynamic, line, start: at, end };
  }
  const other = (end: number): Token => ({ type: 'other', value: text.slice(at, end), line, start: at, end });
  if (c === '/' && regexOk) return other(skipRegex(text, at));
  if (/[A-Za-z_$]/.test(c)) {
    const end = nameEnd(text, at);
    return { type: 'name', value: text.slice(at, end), line, start: at, end };
  }
  if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(text[at + 1] ?? ''))) return other(numberEnd(text, at));
  return { type: 'punct', value: c, line, start: at, end: at + 1 };
}

export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  while (i < text.length) {
    const c = text[i]!;
    if (c === '\n') { line++; i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    const comment = commentEnd(text, i);
    if (comment >= 0) { line += countLines(text, i, comment); i = comment; continue; }
    const token = readToken(text, i, line, regexAllowed(tokens));
    tokens.push(token);
    if (token.type === 'string' || token.type === 'template') line += countLines(text, i, token.end);
    i = token.end;
  }
  return tokens;
}

function readQuoted(text: string, at: number): { end: number; value: string } {
  const quote = text[at];
  let j = at + 1;
  let value = '';
  while (j < text.length && text[j] !== quote && text[j] !== '\n') {
    if (text[j] === '\\') { value += unescapeChar(text, j); j += escapeLength(text, j); continue; }
    value += text[j];
    j++;
  }
  return { end: j + 1, value };
}

function readTemplate(text: string, from: number): { end: number; value: string; dynamic: boolean } {
  let j = from;
  let value = '';
  let dynamic = false;
  while (j < text.length) {
    const c = text[j]!;
    if (c === '\\') { value += unescapeChar(text, j); j += escapeLength(text, j); continue; }
    if (c === '`') return { end: j + 1, value, dynamic };
    if (c === '$' && text[j + 1] === '{') {
      dynamic = true;
      value += '${…}';
      j = skipExpression(text, j + 2);
      continue;
    }
    value += c;
    j++;
  }
  return { end: j, value, dynamic };
}

function skipRegex(text: string, from: number): number {
  let j = from + 1;
  let inClass = false;
  while (j < text.length && text[j] !== '\n') {
    if (text[j] === '\\') { j += 2; continue; }
    if (text[j] === '[') inClass = true;
    else if (text[j] === ']') inClass = false;
    else if (text[j] === '/' && !inClass) break;
    j++;
  }
  j++;
  while (j < text.length && /[a-z]/i.test(text[j]!)) j++;
  return j;
}

function skipLiteral(text: string, at: number): number {
  const c = text[at];
  if (c === '"' || c === "'") return readQuoted(text, at).end;
  if (c === '`') return readTemplate(text, at + 1).end;
  return commentEnd(text, at);
}

function skipExpression(text: string, from: number): number {
  let depth = 1;
  let j = from;
  let last = '(';
  while (j < text.length) {
    const c = text[j]!;
    if (c === '/' && text[j + 1] !== '/' && text[j + 1] !== '*' && /[(,=:[!&|?{};+\-*%<>~^]/.test(last)) { j = skipRegex(text, j); last = 'x'; continue; }
    if (!/\s/.test(c)) last = c;
    const literal = skipLiteral(text, j);
    if (literal >= 0) { j = literal; continue; }
    if (c === '{') depth++;
    if (c === '}') { depth--; if (depth === 0) return j + 1; }
    j++;
  }
  return j;
}

function escapeLength(text: string, at: number): number {
  const next = text[at + 1];
  if (next === 'u' && text[at + 2] === '{') return text.indexOf('}', at) - at + 1;
  if (next === 'u') return 6;
  if (next === 'x') return 4;
  if (next === '\r' && text[at + 2] === '\n') return 3;
  return 2;
}

function unescapeChar(text: string, at: number): string {
  const next = text[at + 1] ?? '';
  const simple: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0', '\n': '', '\r': '' };
  if (next in simple) return simple[next]!;
  if (next === 'u' && text[at + 2] === '{') return String.fromCodePoint(parseInt(text.slice(at + 3, text.indexOf('}', at)), 16));
  if (next === 'u') return String.fromCharCode(parseInt(text.slice(at + 2, at + 6), 16));
  if (next === 'x') return String.fromCharCode(parseInt(text.slice(at + 2, at + 4), 16));
  return next;
}

export type Marker = { kind: 'only' | 'skip' | 'todo' | 'platform'; line: number; text: string; strings: string[] };

export type TestCall = {
  id: string;
  dynamic: boolean;
  line: number;
  body: string;
  top: { id: string; dynamic: boolean };
};

export type Source = { tests: TestCall[]; markers: Marker[]; assertions: Assertion[] };

export type Assertion = { method: string; text: string; line: number };

const TEST_NAMES = new Set(['test', 'it', 'describe', 'suite']);
const PLATFORM = /\bprocess\s*\.\s*(platform|arch|getuid|geteuid|env)\b|\bplatform\s*\(\)|\bWINDOWS\b|\bIS_WINDOWS\b/;
const MODIFIERS = new Set(['only', 'skip', 'todo']);
const OPEN: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

function matching(tokens: Token[], open: number): number {
  const stack: string[] = [];
  for (let k = open; k < tokens.length; k++) {
    const t = tokens[k]!;
    if (t.type !== 'punct') continue;
    if (t.value in OPEN) stack.push(OPEN[t.value]!);
    else if (t.value === ')' || t.value === ']' || t.value === '}') {
      stack.pop();
      if (stack.length === 0) return k;
    }
  }
  return tokens.length - 1;
}

function splitArgs(tokens: Token[], open: number, close: number): Array<[number, number]> {
  const args: Array<[number, number]> = [];
  let depth = 0;
  let from = open + 1;
  for (let k = open + 1; k < close; k++) {
    const t = tokens[k]!;
    if (t.type !== 'punct') continue;
    if (t.value in OPEN) depth++;
    else if (t.value === ')' || t.value === ']' || t.value === '}') depth--;
    else if (t.value === ',' && depth === 0) { args.push([from, k]); from = k + 1; }
  }
  if (from < close) args.push([from, close]);
  return args;
}

function stringsIn(tokens: Token[], from: number, to: number): string[] {
  const out: string[] = [];
  for (let k = from; k < to; k++) {
    const t = tokens[k]!;
    if (t.type === 'string' || (t.type === 'template' && !t.dynamic)) out.push(t.value);
  }
  return out;
}

function textOf(text: string, tokens: Token[], from: number, to: number): string {
  if (from >= to) return '';
  return text.slice(tokens[from]!.start, tokens[to - 1]!.end).replace(/\s+/g, ' ').trim();
}

function optionMarker(text: string, tokens: Token[], [a, b]: [number, number]): Marker | null {
  const key = tokens[a];
  if (!key || (key.type !== 'name' && key.type !== 'string') || !MODIFIERS.has(key.value)) return null;
  const kind = key.value as Marker['kind'];
  if (!isPunctAt(tokens, a + 1, ':')) return a + 1 === b ? { kind, line: key.line, text: key.value, strings: [] } : null;
  const value = textOf(text, tokens, a + 2, b);
  if (value === 'false' || value === 'undefined' || value === "''" || value === '""') return null;
  return { kind, line: key.line, text: value, strings: stringsIn(tokens, a + 2, b) };
}

function optionKeys(text: string, tokens: Token[], from: number): Marker[] {
  if (!isPunctAt(tokens, from, '{')) return [];
  return splitArgs(tokens, from, matching(tokens, from))
    .map((range) => optionMarker(text, tokens, range))
    .filter((m): m is Marker => m !== null);
}

const isPunctAt = (tokens: Token[], k: number, value: string): boolean => tokens[k]?.type === 'punct' && tokens[k]!.value === value;

type Reading = { text: string; tokens: Token[]; skipCalls: readonly string[]; open: Array<{ id: string; dynamic: boolean; end: number }>; out: Source };

function readAssert({ text, tokens, out }: Reading, k: number): void {
  let m = k + 1;
  let method = 'ok';
  if (isPunctAt(tokens, m, '.') && tokens[m + 1]?.type === 'name') { method = tokens[m + 1]!.value; m += 2; }
  if (!isPunctAt(tokens, m, '(')) return;
  const close = matching(tokens, m);
  out.assertions.push({ method, text: textOf(text, tokens, k, close + 1), line: tokens[k]!.line });
}

function readSkipCall({ text, tokens, out }: Reading, k: number): void {
  const t = tokens[k]!;
  const receiver = tokens[k - 2];
  if (receiver?.type === 'name' && TEST_NAMES.has(receiver.value)) return;
  if (!isPunctAt(tokens, k + 1, '(')) return;
  const close = matching(tokens, k + 1);
  const args = textOf(text, tokens, k + 2, close);
  if (t.value !== 'runOnly') out.markers.push({ kind: t.value as 'skip' | 'todo', line: t.line, text: args, strings: stringsIn(tokens, k + 2, close) });
  else if (args !== 'false') out.markers.push({ kind: 'only', line: t.line, text: `runOnly(${args})`, strings: [] });
}

function readPlatformCall({ text, tokens, out }: Reading, k: number): void {
  const t = tokens[k]!;
  const close = matching(tokens, k + 1);
  out.markers.push({ kind: 'platform', line: t.line, text: `${t.value}(${textOf(text, tokens, k + 2, close)})`, strings: stringsIn(tokens, k + 2, close) });
}

function readIfReturn({ text, tokens, out }: Reading, k: number): void {
  const close = matching(tokens, k + 1);
  const condition = textOf(text, tokens, k + 2, close);
  const at = isPunctAt(tokens, close + 1, '{') ? close + 2 : close + 1;
  const ret = tokens[at];
  const next = tokens[at + 1];
  const bare = next === undefined || (next.type === 'punct' && (next.value === ';' || next.value === '}')) || (next.line > ret!.line);
  if (ret?.type === 'name' && ret.value === 'return' && bare && PLATFORM.test(condition)) {
    out.markers.push({ kind: 'skip', line: tokens[k]!.line, text: `if (${condition}) return, with no skip`, strings: [] });
  }
}

function modifierAt(tokens: Token[], m: number): string | null {
  if (!isPunctAt(tokens, m, '.') || tokens[m + 1]?.type !== 'name' || !MODIFIERS.has(tokens[m + 1]!.value)) return null;
  return tokens[m + 1]!.value;
}

function pushTest({ text, tokens, open, out }: Reading, k: number, self: { id: string; dynamic: boolean }, close: number): void {
  const t = tokens[k]!;
  while (open.length > 0 && open[open.length - 1]!.end < k) open.pop();
  out.tests.push({
    ...self,
    line: t.line,
    body: text.slice(t.start, tokens[close]!.end),
    top: open.length > 0 ? { id: open[0]!.id, dynamic: open[0]!.dynamic } : self,
  });
  open.push({ ...self, end: close });
}

function modifierMarker({ text, tokens }: Reading, { k, modifier, name }: { k: number; modifier: string; name: string }, args: Array<[number, number]>): Marker {
  const t = tokens[k]!;
  const rest = args.slice(1).map(([a, b]) => textOf(text, tokens, a, b)).filter((s) => !s.startsWith('(') && !s.startsWith('async') && !s.startsWith('function')).join(', ');
  return { kind: modifier as Marker['kind'], line: t.line, text: `${t.value}.${modifier}(${JSON.stringify(name)})${rest ? ` ${rest}` : ''}`, strings: [] };
}

function readTest(r: Reading, k: number): void {
  const { text, tokens, out } = r;
  const modifier = modifierAt(tokens, k + 1);
  const m = modifier ? k + 3 : k + 1;
  if (!isPunctAt(tokens, m, '(')) return;
  const first = tokens[m + 1];
  if (!first || (first.type !== 'string' && first.type !== 'template')) return;
  const close = matching(tokens, m);
  const args = splitArgs(tokens, m, close);
  pushTest(r, k, { id: first.value, dynamic: first.type === 'template' && first.dynamic }, close);
  if (modifier) out.markers.push(modifierMarker(r, { k, modifier, name: first.value }, args));
  for (const [a] of args.slice(1)) out.markers.push(...optionKeys(text, tokens, a));
}

function isTestName(tokens: Token[], k: number, afterDot: boolean): boolean {
  const name = tokens[k]!.value;
  if (!TEST_NAMES.has(name)) return false;
  return !afterDot || (name === 'test' && tokens[k - 2]?.type === 'name');
}

function readName(r: Reading, k: number): void {
  const { tokens } = r;
  const t = tokens[k]!;
  const afterDot = isPunctAt(tokens, k - 1, '.');
  if (t.value === 'assert' && !afterDot) return readAssert(r, k);
  if (afterDot && (t.value === 'skip' || t.value === 'todo' || t.value === 'runOnly')) return readSkipCall(r, k);
  const call = !afterDot && isPunctAt(tokens, k + 1, '(');
  if (call && r.skipCalls.includes(t.value)) return readPlatformCall(r, k);
  if (call && t.value === 'if') return readIfReturn(r, k);
  if (isTestName(tokens, k, afterDot)) readTest(r, k);
}

export function readSource(text: string, skipCalls: readonly string[] = ['platformSkip']): Source {
  const tokens = tokenize(text);
  const r: Reading = { text, tokens, skipCalls, open: [], out: { tests: [], markers: [], assertions: [] } };
  tokens.forEach((t, k) => { if (t.type === 'name') readName(r, k); });
  return r.out;
}

export function namePattern(id: string, dynamic: boolean): RegExp {
  const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  if (!dynamic) return new RegExp(`^${escape(id)}$`);
  return new RegExp(`^${id.split('${…}').map(escape).join('.*')}$`);
}

export const EXACT = new Set(['equal', 'strictEqual', 'deepEqual', 'deepStrictEqual', 'notEqual', 'notStrictEqual', 'notDeepEqual', 'notDeepStrictEqual', 'partialDeepStrictEqual']);

export function isPattern(a: Assertion): boolean {
  if (a.method === 'match' || a.method === 'doesNotMatch') return true;
  if (a.method === 'ok') return /\.(includes|startsWith|endsWith|test|search|some)\(/.test(a.text);
  return false;
}
