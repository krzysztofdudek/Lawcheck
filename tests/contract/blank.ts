export interface Literal {
  value: string;
  prefix: string;
  dynamic: boolean;
  end: number;
}

const KEYWORDS = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'instanceof', 'yield', 'await']);
const BEFORE_REGEX = '(,=:[!&|?{};+-*%<>~^';

class Blanker {
  readonly text: string;
  readonly code: string[];
  readonly literals = new Map<number, Literal>();
  private last = '';
  private lastWord = '';

  constructor(text: string) {
    this.text = text;
    this.code = text.split('');
  }

  private wipe(from: number, to: number): void {
    for (let k = from; k < to; k++) if (this.code[k] !== '\n') this.code[k] = ' ';
  }

  private quoted(start: number): number {
    const text = this.text;
    const quote = text[start]!;
    let i = start + 1;
    let value = '';
    while (i < text.length && text[i] !== quote) {
      if (text[i] === '\\') {
        value += text[i + 1] ?? '';
        i += 2;
      } else value += text[i++];
    }
    this.literals.set(start, { value, prefix: value, dynamic: false, end: i + 1 });
    this.wipe(start, i + 1);
    return i + 1;
  }

  private template(start: number): number {
    const text = this.text;
    let i = start + 1;
    let value = '';
    let prefix: string | null = null;
    let dynamic = false;
    this.wipe(start, start + 1);
    while (i < text.length && text[i] !== '`') {
      if (text[i] === '\\') {
        value += text[i + 1] ?? '';
        this.wipe(i, i + 2);
        i += 2;
      } else if (text[i] === '$' && text[i + 1] === '{') {
        dynamic = true;
        prefix ??= value;
        this.wipe(i, i + 2);
        i = this.scan(i + 2, true);
        this.wipe(i - 1, i);
      } else {
        value += text[i];
        this.wipe(i, i + 1);
        i++;
      }
    }
    this.wipe(i, i + 1);
    this.literals.set(start, { value, prefix: prefix ?? value, dynamic, end: i + 1 });
    return i + 1;
  }

  private regex(i: number): number {
    const text = this.text;
    let k = i + 1;
    let inClass = false;
    while (k < text.length && (text[k] !== '/' || inClass) && text[k] !== '\n') {
      if (text[k] === '\\') k++;
      else if (text[k] === '[') inClass = true;
      else if (text[k] === ']') inClass = false;
      k++;
    }
    k++;
    while (k < text.length && /[a-z]/.test(text[k]!)) k++;
    this.wipe(i, k);
    return k;
  }

  private comment(i: number): number | null {
    const text = this.text;
    if (text[i] !== '/') return null;
    let e: number;
    if (text[i + 1] === '/') {
      e = text.indexOf('\n', i);
      if (e < 0) e = text.length;
    } else if (text[i + 1] === '*') {
      e = text.indexOf('*/', i + 2);
      e = e < 0 ? text.length : e + 2;
    } else return null;
    this.wipe(i, e);
    return e;
  }

  private literal(i: number): number | null {
    const c = this.text[i]!;
    let end: number;
    if (c === "'" || c === '"') end = this.quoted(i);
    else if (c === '`') end = this.template(i);
    else if (c === '/' && (this.last === '' || BEFORE_REGEX.includes(this.last) || KEYWORDS.has(this.lastWord))) end = this.regex(i);
    else return null;
    this.last = '"';
    return end;
  }

  private note(i: number): void {
    const c = this.text[i]!;
    if (c === '{' || c === '}') this.last = c;
    else if (!/\s/.test(c)) {
      this.last = c;
      this.lastWord = /[\w$]/.test(c) ? (/[\w$]/.test(this.text[i - 1] ?? '') ? this.lastWord + c : c) : '';
    }
  }

  scan(from: number, stop: boolean): number {
    let i = from;
    let depth = 0;
    while (i < this.text.length) {
      const skipped = this.comment(i) ?? this.literal(i);
      if (skipped !== null) {
        i = skipped;
        continue;
      }
      const c = this.text[i];
      if (c === '}' && depth === 0 && stop) return i + 1;
      if (c === '{') depth++;
      else if (c === '}') depth--;
      this.note(i);
      i++;
    }
    return i;
  }
}

export function blank(text: string): { code: string; literals: Map<number, Literal> } {
  const blanker = new Blanker(text);
  blanker.scan(0, false);
  return { code: blanker.code.join(''), literals: blanker.literals };
}

export function stringsOf(text: string): string[] {
  return [...blank(text).literals.values()].map((l) => l.value);
}
