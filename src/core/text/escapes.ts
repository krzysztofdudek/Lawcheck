import { present } from './present.js';
// Promise I-out-1 of design/promises.md and the escapes of docs/codes.md: no text output holds these, and no JSON document holds them raw. Format characters (Unicode category Cf) all count but the joiners U+200C and U+200D, which scripts and emoji sequences need.
const FORBIDDEN = /[\x00-\x09\x0b-\x1f\x7f-\x9f\u2028\u2029]|(?![\u200c\u200d])\p{Cf}/gu;
const RAW_IN_JSON = /[\x7f-\x9f\u2028\u2029]|(?![\u200c\u200d])\p{Cf}/gu;
// A line that starts like a command of GitHub Actions or Azure Pipelines; GitHub reads a command after leading white space, and Azure reads ##vso[ anywhere in a line.
const FORGED = /^(\s*)(::|##\[)/;
const AZURE = /##vso\[/g;
const NAMED: Record<string, string> = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };

function units(c: string): string {
  return [...Array(c.length).keys()].map((i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`).join('');
}

function escaped(c: string): string {
  const code = c.charCodeAt(0);
  return NAMED[c] ?? (code < 0x80 ? `\\x${code.toString(16).padStart(2, '0')}` : units(c));
}

export function plain(text: string): string {
  return text.replace(/\n/g, escaped).replace(FORBIDDEN, escaped);
}

export function safeText(output: string): string {
  return output
    .split('\n')
    .map((line) =>
      line
        .replace(FORBIDDEN, escaped)
        .replace(AZURE, '\\x23#vso[')
        .replace(FORGED, (_, space: string, start: string) => space + escaped(start.charAt(0)) + start.slice(1)),
    )
    .join('\n');
}

export function safeJson(output: string): string {
  return output.replace(RAW_IN_JSON, units);
}

// A path inside a sentence also has its backslashes escaped, so that a name never reads as an escape of its own.
const UNSAFE = /[\\\p{Cc}\p{Cf}\u2028\u2029]/gu;

export function named(path: string): string {
  return path.replace(UNSAFE, (c) => {
    if (c === '\\') return '\\\\';
    const code = present(c.codePointAt(0));
    if (code === 0x200c || code === 0x200d) return c;
    return code > 0xffff ? `\\u{${code.toString(16)}}` : `\\u${code.toString(16).padStart(4, '0')}`;
  });
}
