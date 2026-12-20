import { TEST_NUMBERS } from '../guard/names.ts';
import { blank, type Literal } from './blank.ts';

export interface TestName {
  file: string;
  name: string;
}

export interface Scanned {
  tests: TestName[];
  skipped: string[];
  problems: string[];
}

const LEAD = new RegExp(
  `^(?:(${TEST_NUMBERS})|(I-[a-z]+-\\d+|harness-(?:\\d+|count))|(S\\d+-\\d+|U-\\d+|R-\\d+|T[1-8])|([a-z][a-z/-]* §[\\w.]+)|(question \\d+)):`,
);

export function leadsWithSource(name: string): boolean {
  return LEAD.test(name);
}

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

function matching(body: string, open: number, up: string, down: string): number {
  let depth = 0;
  for (let i = open; i < body.length; i++) {
    if (body[i] === up) depth++;
    else if (body[i] === down && --depth === 0) return i;
  }
  return body.length;
}

function definitionOf(body: string, name: string): string {
  const id = name.replace(/\$/g, '\\$');
  const fn = new RegExp(`\\bfunction\\s*\\*?\\s+${id}\\s*\\(`).exec(body);
  if (fn !== null) {
    const open = body.indexOf('{', matching(body, fn.index + fn[0].length - 1, '(', ')'));
    return open < 0 ? '' : body.slice(fn.index, matching(body, open, '{', '}') + 1);
  }
  const variable = new RegExp(`\\b(?:const|let|var)\\s+${id}\\s*=`).exec(body);
  if (variable === null) return '';
  const from = variable.index + variable[0].length;
  const block = /^\s*(?:async\s*)?(?:function\b[^{]*|(?:\([^)]*\)|[\w$]+)\s*=>\s*)\{/.exec(body.slice(from));
  if (block !== null) return body.slice(variable.index, matching(body, from + block[0].length - 1, '{', '}') + 1);
  const end = body.slice(from).search(/;|\n/);
  return body.slice(variable.index, end < 0 ? body.length : from + end);
}

function argumentsAt(body: string, text: string, open: number): string[] {
  const close = matching(body, open, '(', ')');
  const out: string[] = [];
  let depth = 0;
  let from = open + 1;
  for (let i = open + 1; i < close; i++) {
    const c = body[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) {
      out.push(text.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(text.slice(from, close).trim());
  return out;
}

interface Source {
  file: string;
  text: string;
  body: string;
  literals: Map<number, Literal>;
  problems: string[];
}

function swallowed(src: Source, at: number): boolean {
  const end = matching(src.body, at, '{', '}');
  if (!/\bassert\b/.test(src.body.slice(at, end))) return false;
  const after = /^\s*catch\s*(?:\([^)]*\))?\s*\{/.exec(src.body.slice(end + 1));
  if (after === null) return false;
  const catchOpen = end + 1 + after[0].length - 1;
  return !/\bthrow\b/.test(src.body.slice(catchOpen, matching(src.body, catchOpen, '{', '}')));
}

// The assertions that cannot fail: one on a literal that is true, the same expression on both sides of an equality, one that a catch swallows.
function unfailing(src: Source, from: number, to: number, where: string): void {
  const { body, text } = src;
  const inside = body.slice(from, to);
  const call = /(?<![\w$.])assert(?:\.(?:ok|strict\.ok))?\s*\(/g;
  for (let m = call.exec(inside); m !== null; m = call.exec(inside)) {
    const first = argumentsAt(body, text, from + m.index + m[0].length - 1)[0] ?? '';
    if (/^(true|!0|[1-9]\d*|'[^']*'|"[^"]*"|`[^`$]*`)$/.test(first)) src.problems.push(`${where}: an assertion on the literal ${first}, which cannot fail`);
  }
  const equal = /(?<![\w$.])assert\.(?:strict\.)?(?:equal|strictEqual|deepEqual|deepStrictEqual)\s*\(/g;
  for (let m = equal.exec(inside); m !== null; m = equal.exec(inside)) {
    const [a, b] = argumentsAt(body, text, from + m.index + m[0].length - 1);
    if (a !== undefined && a !== '' && a === b) src.problems.push(`${where}: an assertion with ${a} on both sides, which cannot fail`);
  }
  const attempt = /\btry\s*\{/g;
  for (let m = attempt.exec(inside); m !== null; m = attempt.exec(inside)) {
    if (swallowed(src, from + m.index + m[0].length - 1)) src.problems.push(`${where}: an assertion inside a try whose catch does not throw, so it cannot fail the test`);
  }
}

function importProblems(file: string, clause: string): string[] {
  const problems: string[] = [];
  const named = /\{([^}]*)\}/.exec(clause);
  const rest = clause.replace(/\{[^}]*\}/, '').replace(/,/g, ' ').trim();
  if (rest.startsWith('*')) problems.push(`${file}: node:test is imported as a namespace; import test, describe and it by name`);
  else if (rest !== '' && rest !== 'test') problems.push(`${file}: the default import of node:test is "${rest}", an alias; it must be test`);
  for (const spec of (named?.[1] ?? '').split(',').map((s) => s.trim()).filter((s) => s !== '')) {
    if (/\bas\b/.test(spec)) problems.push(`${file}: "${spec}" imports from node:test under another name; the rail reads test, describe and it only as they are`);
    else if (spec === 'suite') problems.push(`${file}: suite is not read; use describe`);
  }
  return problems;
}

function withoutTestImports(src: Source, code: string): string {
  const { text } = src;
  const importPattern = /\bimport\s+(?:type\s+)?([^;'"`]*?)\s*from(?=[\s'"])/g;
  let imported = false;
  const hidden = code.split('');
  for (let m = importPattern.exec(code); m !== null; m = importPattern.exec(code)) {
    const at = m.index + m[0].length;
    let j = at;
    while (/\s/.test(text[j] ?? '')) j++;
    const from = src.literals.get(j);
    if (from?.value !== 'node:test') continue;
    imported = true;
    for (let k = m.index; k < from.end; k++) if (hidden[k] !== '\n') hidden[k] = ' ';
    const clause = text.slice(m.index, at).replace(/^import\s+(?:type\s+)?/, '').replace(/\s*from\s*$/, '');
    src.problems.push(...importProblems(src.file, clause));
  }
  if (!imported) src.problems.push(`${src.file}: imports nothing from node:test, so no test in it is read`);
  return hidden.join('');
}

interface Found {
  index: number;
  end: number;
  name: string;
  skipped: boolean;
  describe: boolean;
}

interface Call {
  where: string;
  callee: string;
  member: string | undefined;
  literal: Literal;
  close: number;
}

function refusal(where: string, callee: string, member: string | undefined, literal: Literal | undefined): string | null {
  if (callee === 'suite') return `${where}: suite() is not read; use describe`;
  if (literal === undefined || (literal.dynamic && !leadsWithSource(literal.prefix))) return `${where}: the name of this ${callee}() call is not a literal string, or a template whose literal start holds the source and its colon, so the rail cannot read it`;
  if (member === 'only') return `${where}: ${callee}.only is not allowed`;
  if (member !== undefined && member !== 'skip' && member !== 'todo') return `${where}: ${callee}.${member}() is not read`;
  return null;
}

function skippedByOptions(src: Source, call: Call): boolean {
  const { body } = src;
  let k = call.literal.end;
  while (/\s/.test(body[k] ?? '')) k++;
  if (body[k] !== ',') return false;
  let o = k + 1;
  while (/\s/.test(body[o] ?? '')) o++;
  if (body[o] === '{') return /\b(skip|todo|only)\b(?!\s*:\s*false\b)/.test(body.slice(o, matching(body, o, '{', '}') + 1));
  if (/^(?:async\b|function\b|\(|[\w$]+\s*=>)/.test(body.slice(o, o + 40))) return false;
  src.problems.push(`${call.where}: the second argument of this ${call.callee}() call is neither an options object nor a function written there, so the rail cannot see a skip`);
  return true;
}

function functionBody(region: string): { inner: string; at: number } | null {
  const arrow = region.indexOf('=>');
  const plain = region.search(/function\b[^{]*\{/);
  let b: number;
  if (arrow >= 0 && (plain < 0 || arrow < plain)) {
    b = arrow + 2;
    while (/\s/.test(region[b] ?? '')) b++;
    if (region[b] !== '{') return null;
  } else if (plain >= 0) b = region.indexOf('{', plain);
  else return null;
  return { inner: region.slice(b + 1, matching(region, b, '{', '}')), at: b + 1 };
}

function readCall(src: Source, m: RegExpExecArray): Found | null {
  const { body, text } = src;
  const where = `${src.file}:${lineOf(text, m.index)}`;
  const callee = m[1] ?? 't.test';
  const member = m[2];
  const open = m.index + m[0].length - 1;
  const close = matching(body, open, '(', ')');
  let j = open + 1;
  while (/\s/.test(text[j] ?? '')) j++;
  const literal = src.literals.get(j);
  const refused = refusal(where, callee, member, literal);
  if (refused !== null) {
    src.problems.push(refused);
    return null;
  }
  const call: Call = { where, callee, member, literal: literal!, close };
  const skipped = skippedByOptions(src, call) || member === 'skip' || member === 'todo';
  const name = call.literal.dynamic ? call.literal.prefix : call.literal.value;
  if (!skipped && callee !== 'describe') testBodyProblems(src, call, name);
  return { index: m.index, end: close, name, skipped, describe: callee === 'describe' };
}

function testBodyProblems(src: Source, call: Call, name: string): void {
  const found = functionBody(src.body.slice(call.literal.end, call.close));
  if (found === null) return;
  const at = call.literal.end + found.at;
  unfailing(src, at, at + found.inner.length, call.where);
  if (/^(?:return\s*;?)*$/.test(found.inner.replace(/\s+/g, ' ').trim())) src.problems.push(`${call.where}: the test "${name}" asserts nothing: its body is empty or only returns`);
}

function callsOf(src: Source): Found[] {
  const call = /(?<![\w$.])(test|it|describe|suite)(?:\s*\.\s*(\w+))?\s*\(|(?<![\w$.])t\s*\.\s*test\s*\(/g;
  const found: Found[] = [];
  for (let m = call.exec(src.body); m !== null; m = call.exec(src.body)) {
    const read = readCall(src, m);
    if (read !== null) found.push(read);
  }
  return found;
}

function sortFound(file: string, found: Found[], result: Scanned): void {
  const hidden = found.filter((f) => f.describe && f.skipped);
  for (const f of found) {
    if (f.describe) continue;
    const inside = hidden.some((d) => f.index > d.index && f.index < d.end);
    if (f.skipped || inside) result.skipped.push(`${file}: ${f.name}`);
    else result.tests.push({ file, name: f.name });
  }
}

const asserts = (body: string, open: number): boolean => /\b(assert|expectBroken)\b/.test(body.slice(open, matching(body, open, '(', ')')));

function hookProblems(src: Source): void {
  const hook = /(?<![\w$.])(beforeEach|afterEach|before|after)\s*\(/g;
  for (let m = hook.exec(src.body); m !== null; m = hook.exec(src.body)) {
    if (asserts(src.body, m.index + m[0].length - 1)) src.problems.push(`${src.file}:${lineOf(src.text, m.index)}: an assertion in ${m[1]}() counts for no test`);
  }
}

function timerProblem(src: Source, m: RegExpExecArray): string | null {
  const { body } = src;
  const where = `${src.file}:${lineOf(src.text, m.index)}`;
  const open = m.index + m[0].length - 1;
  if (asserts(body, open)) return `${where}: an assertion in the callback of ${m[1]}() may run after its test has ended`;
  const callback = /^\s*([A-Za-z_$][\w$]*)\s*[,.)]/.exec(body.slice(open + 1))?.[1];
  if (callback === undefined || ['function', 'async', 'new', 'await'].includes(callback)) return null;
  if (!/\b(assert|expectBroken)\b/.test(definitionOf(body, callback))) return null;
  return `${where}: an assertion in ${callback}, the callback of ${m[1]}(), may run after its test has ended`;
}

function timerProblems(src: Source): void {
  const timer = /(?<![\w$])(setTimeout|setInterval|setImmediate|queueMicrotask|nextTick)\s*\(/g;
  for (let m = timer.exec(src.body); m !== null; m = timer.exec(src.body)) {
    const problem = timerProblem(src, m);
    if (problem !== null) src.problems.push(problem);
  }
}

export function scanTests(file: string, text: string): Scanned {
  const result: Scanned = { tests: [], skipped: [], problems: [] };
  const { code, literals } = blank(text);
  const src: Source = { file, text, body: '', literals, problems: result.problems };
  src.body = withoutTestImports(src, code);
  sortFound(file, callsOf(src), result);
  hookProblems(src);
  timerProblems(src);
  const alias = /(?<![\w$.])=\s*(test|it|describe)\s*[;,\n)]/g;
  for (let m = alias.exec(src.body); m !== null; m = alias.exec(src.body)) result.problems.push(`${file}:${lineOf(text, m.index)}: ${m[1]} is assigned to another name, so calls through it cannot be read`);
  return result;
}
