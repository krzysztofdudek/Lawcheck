import { join, sep } from 'node:path';

const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const PLAIN = /^[^\\\n\r]*$/;
const HEX = '0123456789abcdef';

// The well-formed sequences of more than one byte, as table 3-7 of the Unicode Standard lists them: the range of the lead byte, how many bytes follow, and the range of the first of them. The others run from 80 to BF.
const SEQUENCES = [
  { from: 0xc2, to: 0xdf, more: 1, low: 0x80, high: 0xbf },
  { from: 0xe0, to: 0xe0, more: 2, low: 0xa0, high: 0xbf },
  { from: 0xe1, to: 0xec, more: 2, low: 0x80, high: 0xbf },
  { from: 0xed, to: 0xed, more: 2, low: 0x80, high: 0x9f },
  { from: 0xee, to: 0xef, more: 2, low: 0x80, high: 0xbf },
  { from: 0xf0, to: 0xf0, more: 3, low: 0x90, high: 0xbf },
  { from: 0xf1, to: 0xf3, more: 3, low: 0x80, high: 0xbf },
  { from: 0xf4, to: 0xf4, more: 3, low: 0x80, high: 0x8f },
];

function sequence(bytes, at) {
  const lead = bytes[at];
  if (lead < 0x80) return 1;
  const row = SEQUENCES.find(({ from, to }) => lead >= from && lead <= to);
  if (row === undefined || at + row.more >= bytes.length) return 0;
  const [first, ...others] = bytes.subarray(at + 1, at + 1 + row.more);
  const whole = first >= row.low && first <= row.high && others.every((byte) => byte >= 0x80 && byte <= 0xbf);
  return whole ? row.more + 1 : 0;
}

// A name is the text of its bytes, with a backslash, a line break and each byte that is no UTF-8 written as an escape, so that every name maps back to its bytes (design/decisions.md, 80). The hooks ship without the tool and hold their own copy of src/core/text/names.ts, which a property test holds equal.
export function nameOf(bytes) {
  try {
    const text = strict.decode(bytes);
    if (PLAIN.test(text)) return text;
  } catch {}
  let out = '';
  for (let at = 0; at < bytes.length; ) {
    const length = sequence(bytes, at);
    if (length === 0) {
      out += `\\x${HEX[bytes[at] >> 4]}${HEX[bytes[at] & 15]}`;
      at++;
      continue;
    }
    const ch = strict.decode(bytes.subarray(at, at + length));
    out += ch === '\\' ? '\\\\' : ch === '\n' ? '\\n' : ch === '\r' ? '\\r' : ch;
    at += length;
  }
  return out;
}

const NAMED = { '\\': 0x5c, n: 0x0a, r: 0x0d, t: 0x09 };

export function bytesOfName(name) {
  if (!name.includes('\\')) return Buffer.from(name, 'utf8');
  const parts = [];
  let plain = '';
  const flush = () => {
    if (plain !== '') parts.push(Buffer.from(plain, 'utf8'));
    plain = '';
  };
  for (let i = 0; i < name.length; i++) {
    const ch = name[i];
    if (ch !== '\\') {
      plain += ch;
      continue;
    }
    const next = name[i + 1];
    if (next !== undefined && Object.hasOwn(NAMED, next)) {
      flush();
      parts.push(Buffer.from([NAMED[next]]));
      i++;
    } else if (next === 'x' && /^[0-9a-fA-F]{2}$/.test(name.slice(i + 2, i + 4))) {
      flush();
      parts.push(Buffer.from([parseInt(name.slice(i + 2, i + 4), 16)]));
      i += 3;
    } else if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(name.slice(i + 2, i + 6))) {
      plain += String.fromCharCode(parseInt(name.slice(i + 2, i + 6), 16));
      i += 5;
    } else {
      plain += ch;
    }
  }
  flush();
  return Buffer.concat(parts);
}

export function onDisk(root, name) {
  if (sep === '\\' || !name.includes('\\')) return join(root, name);
  return Buffer.concat([Buffer.from(join(root, '/'), 'utf8'), bytesOfName(name)]);
}

export function quotedLine(prefix, bytes) {
  const out = [0x22];
  for (const byte of [...Buffer.from(prefix, 'utf8'), ...bytes]) {
    if (byte === 0x22 || byte === 0x5c) out.push(0x5c, byte);
    else if (byte < 0x20 || byte >= 0x7f) out.push(0x5c, ...Buffer.from(byte.toString(8).padStart(3, '0')));
    else out.push(byte);
  }
  out.push(0x22, 0x0a);
  return Buffer.from(out);
}
