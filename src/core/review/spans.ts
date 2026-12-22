import { present } from '../text/present.js';
const OPEN = 0x7b;
const CLOSE = 0x7d;
const OPEN_LIST = 0x5b;
const CLOSE_LIST = 0x5d;
const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const COLON = 0x3a;
const COMMA = 0x2c;

function isSpace(c: number): boolean {
  return c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d;
}

function isDigit(c: number): boolean {
  return c >= 0x30 && c <= 0x39;
}

function isHex(c: number): boolean {
  return isDigit(c) || (c >= 0x41 && c <= 0x46) || (c >= 0x61 && c <= 0x66);
}

type After = number;
const NO_PART: After = -1;

function afterEscape(text: string, backslash: number): After {
  const at = backslash + 1;
  if (text.charCodeAt(at) !== 0x75) return '"\\/bfnrt'.includes(text[at] ?? '') ? at + 1 : NO_PART;
  for (let k = 1; k <= 4; k++) if (!isHex(text.charCodeAt(at + k))) return NO_PART;
  return at + 5;
}

function afterString(text: string, quote: number): After {
  let i = quote + 1;
  while (i < text.length) {
    const c = text.charCodeAt(i);
    if (c === QUOTE) return i + 1;
    if (c < 0x20) return NO_PART;
    i = c === BACKSLASH ? afterEscape(text, i) : i + 1;
    if (i === NO_PART) return NO_PART;
  }
  return NO_PART;
}

function afterDigits(text: string, start: number): After {
  let i = start;
  while (isDigit(text.charCodeAt(i))) i++;
  return i === start ? NO_PART : i;
}

function afterExponent(text: string, start: number): After {
  const sign = text.charCodeAt(start);
  return afterDigits(text, sign === 0x2b || sign === 0x2d ? start + 1 : start);
}

function afterNumber(text: string, start: number): After {
  const first = text.charCodeAt(start) === 0x2d ? start + 1 : start;
  let i = text.charCodeAt(first) === 0x30 ? first + 1 : afterDigits(text, first);
  if (i !== NO_PART && text.charCodeAt(i) === 0x2e) i = afterDigits(text, i + 1);
  if (i === NO_PART) return NO_PART;
  const e = text.charCodeAt(i);
  return e === 0x65 || e === 0x45 ? afterExponent(text, i + 1) : i;
}

function afterScalar(text: string, start: number): After {
  const c = text.charCodeAt(start);
  if (c === QUOTE) return afterString(text, start);
  if (c === 0x2d || isDigit(c)) return afterNumber(text, start);
  const word = ['true', 'false', 'null'].find((known) => text.startsWith(known, start));
  return word === undefined ? NO_PART : start + word.length;
}

export interface Span {
  end: number;
  verdicts: number;
}

interface Frame {
  start: number;
  object: boolean;
  expect: 'key' | 'colon' | 'value' | 'next';
  first: boolean;
  verdicts: number;
}

function frameAt(start: number, object: boolean): Frame {
  return { start, object, expect: object ? 'key' : 'value', first: true, verdicts: 0 };
}

function valueDone(frame: Frame | undefined): void {
  if (frame === undefined) return;
  frame.expect = 'next';
  frame.first = false;
}

function closes({ object, expect, first }: Frame, c: number): boolean {
  if (c !== (object ? CLOSE : CLOSE_LIST)) return false;
  return expect === 'next' || (first && expect === (object ? 'key' : 'value'));
}

export class Spans {
  private readonly known = new Map<number, Span | null>();

  constructor(private readonly text: string) {}

  at(start: number): Span | null {
    if (!this.known.has(start)) this.read(start);
    return this.known.get(start) ?? null;
  }

  // One pass of a JSON reader with an explicit stack, from the `{` at start. Every object it closes and every object it was inside when it failed is remembered, so no later start reads that text again; a text is read at most once in each of the three states a reader can be in at a character (outside a string, inside one, after a backslash inside one), so the work is linear in the answer.
  private read(start: number): void {
    const stack = [frameAt(start, true)];
    let i: After = start + 1;
    while (stack.length > 0 && i !== NO_PART) {
      while (i < this.text.length && isSpace(this.text.charCodeAt(i))) i++;
      i = i < this.text.length ? this.step(stack, i) : NO_PART;
    }
    for (const frame of stack) if (frame.object) this.known.set(frame.start, null);
  }

  private step(stack: Frame[], i: number): After {
    const top = present(stack[stack.length - 1]);
    const c = this.text.charCodeAt(i);
    if (closes(top, c)) return this.close(stack, i);
    switch (top.expect) {
      case 'key':
        return this.key(top, i);
      case 'colon':
        top.expect = 'value';
        return c === COLON ? i + 1 : NO_PART;
      case 'next':
        top.expect = top.object ? 'key' : 'value';
        return c === COMMA ? i + 1 : NO_PART;
      case 'value':
        return this.value(stack, i);
    }
  }

  private key(top: Frame, i: number): After {
    if (this.text.charCodeAt(i) !== QUOTE) return NO_PART;
    const end = afterString(this.text, i);
    if (end === NO_PART) return NO_PART;
    const key = this.text.slice(i, end);
    if (key === '"verdict"' || (key.includes('\\') && JSON.parse(key) === 'verdict')) top.verdicts++;
    top.expect = 'colon';
    return end;
  }

  private value(stack: Frame[], i: number): After {
    const c = this.text.charCodeAt(i);
    const known = c === OPEN ? this.known.get(i) : undefined;
    if (known === null) return NO_PART;
    if (known === undefined && (c === OPEN || c === OPEN_LIST)) {
      stack.push(frameAt(i, c === OPEN));
      return i + 1;
    }
    const end = known === undefined ? afterScalar(this.text, i) : known.end + 1;
    if (end !== NO_PART) valueDone(stack[stack.length - 1]);
    return end;
  }

  private close(stack: Frame[], i: number): After {
    const frame = present(stack.pop());
    if (frame.object) this.known.set(frame.start, { end: i, verdicts: frame.verdicts });
    valueDone(stack[stack.length - 1]);
    return i + 1;
  }
}
