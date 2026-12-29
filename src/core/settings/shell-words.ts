// The words and operators of a POSIX shell text, as far as a reader of a hook needs them. An operator is a word of its own with op set.
export interface Token {
  text: string;
  op: boolean;
  // The line of the text the token stands on, from 0.
  line: number;
}

const OPERATORS = ['&&', '||', ';;', ';', '&', '|', '(', ')', '\n'];

export function shWord(word: string): string {
  return /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;
}

interface Reading {
  text: string;
  at: number;
}

// The end of what starts at from and closes with close, a quote or a parenthesis of $( ).
function closing(text: string, from: number, close: string): number {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    if (text[i] === '\\' && close !== "'") i++;
    else if (close === ')' && text[i] === '(') depth++;
    else if (text[i] === close) {
      if (depth === 0) return i;
      depth--;
    }
  }
  return text.length;
}

// One word from at: quotes are taken off, and $( ) and ${ } stay whole.
function word(reading: Reading): string {
  const { text } = reading;
  let out = '';
  while (reading.at < text.length) {
    const c = text.charAt(reading.at);
    if (' \t\n;&|()'.includes(c)) break;
    if (c === "'" || c === '"') {
      const end = closing(text, reading.at + 1, c);
      out += text.slice(reading.at + 1, end);
      reading.at = end + 1;
    } else if (c === '$' && text[reading.at + 1] === '(') {
      const end = closing(text, reading.at + 2, ')');
      out += text.slice(reading.at, end + 1);
      reading.at = end + 1;
    } else if (c === '\\') {
      out += text[reading.at + 1] ?? '';
      reading.at += 2;
    } else {
      out += c;
      reading.at++;
    }
  }
  return out;
}

export function shellTokens(source: string): Token[] {
  const reading: Reading = { text: source.replace(/\r\n/g, '\n'), at: 0 };
  const out: Token[] = [];
  let line = 0;
  while (reading.at < reading.text.length) {
    const rest = reading.text.slice(reading.at, reading.at + 2);
    const skipped = /^([ \t]+|\\\n)/.exec(rest);
    if (skipped !== null) {
      if (skipped[0] === '\\\n') line++;
      reading.at += skipped[0].length;
      continue;
    }
    if (rest.startsWith('#')) {
      const end = reading.text.indexOf('\n', reading.at);
      reading.at = end < 0 ? reading.text.length : end;
      continue;
    }
    const operator = OPERATORS.find((op) => rest.startsWith(op));
    // The > of a redirection keeps its & and |, as in 2>&1.
    const redirect = /^[<>]/.test(rest);
    if (operator !== undefined) {
      out.push({ text: operator, op: true, line });
      reading.at += operator.length;
      if (operator === '\n') line++;
    } else if (redirect) {
      reading.at += /^[<>]*&?\|?[ \t]*/.exec(reading.text.slice(reading.at))?.[0].length ?? 1;
      word(reading);
    } else {
      const start = reading.at;
      const text = word(reading);
      line += reading.text.slice(start, reading.at).split('\n').length - 1;
      // A number before a redirection is its file descriptor, and no word of the command.
      if (!(/^\d$/.test(text) && /^[<>]/.test(reading.text.slice(reading.at)))) out.push({ text, op: false, line });
    }
  }
  return out;
}
