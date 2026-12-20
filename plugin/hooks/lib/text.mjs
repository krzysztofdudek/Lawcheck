export const LINE_LIMIT = 2000;

export function cutLine(line) {
  if (line.length <= LINE_LIMIT) return line;
  let end = LINE_LIMIT - 40;
  const last = line.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end--;
  return `${line.slice(0, end)}... (${line.length - end} more characters)`;
}

export function cutPoints(text, max) {
  return [...text].slice(0, max).join('');
}

export function firstLine(text) {
  return String(text).split('\n')[0];
}

// The characters of promise I-out-1 of design/promises.md, written as the tool writes them, for text the hook echoes from input it does not own.
const FORBIDDEN = /[\x00-\x09\x0b-\x1f\x7f-\x9f\u2028\u2029]|(?![\u200c\u200d])\p{Cf}/gu;

function units(c) {
  return [...Array(c.length).keys()].map((i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`).join('');
}

function escaped(c) {
  if (c === '\r') return '\\r';
  if (c === '\t') return '\\t';
  const code = c.charCodeAt(0);
  return code < 0x80 ? `\\x${code.toString(16).padStart(2, '0')}` : units(c);
}

export function plainText(text) {
  return text.replace(FORBIDDEN, escaped);
}
