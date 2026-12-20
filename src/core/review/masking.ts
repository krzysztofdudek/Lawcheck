// Decision 89 of design/decisions.md: the exact key is written as [key] wherever Lawcheck prints or writes it.
export const KEY_SHOWN = '[key]';

// A text with every key of the run written as [key].
export type Hide = (text: string) => string;

// The private key that signs the passes a review records, when the law names signers.
export const SIGNING_KEY = 'LAWCHECK_SIGNING_KEY';

const NAMED_ESCAPES: Record<string, string> = { '"': '\\"', '\\': '\\\\', '/': '\\/', '\b': '\\b', '\f': '\\f', '\n': '\\n', '\r': '\\r', '\t': '\\t' };

// The key in any spelling JSON allows: each character as it is, as a \u escape, or by its short escape.
function spellings(key: string): string {
  const anyCase = (digit: string) => (/[a-f]/.test(digit) ? `[${digit}${digit.toUpperCase()}]` : digit);
  const parts = [...key].map((c) => {
    const codes = [...Array(c.length).keys()].map((i) => c.charCodeAt(i).toString(16).padStart(4, '0'));
    const units = codes.map((code) => `\\\\u${[...code].map(anyCase).join('')}`).join('');
    const named = NAMED_ESCAPES[c];
    return `(?:${named === undefined ? '' : `${named.replace(/\\/g, '\\\\')}|`}${units}|${c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')})`;
  });
  return parts.join('');
}

// Decision 93 of design/decisions.md: a key shorter than this is no secret, such as a dummy key for a local endpoint, and replacing it would garble names that hold it.
export const SHORTEST = 8;

export function hidden(text: string, keys: string[]): string {
  const list = [...new Set(keys)].filter((key) => [...key].length >= SHORTEST).sort((a, b) => b.length - a.length);
  if (list.length === 0) return text;
  // [key] itself is matched first, so a text that passes here twice stays as it was.
  return text.replace(new RegExp(['\\[key\\]', ...list.map(spellings)].join('|'), 'g'), KEY_SHOWN);
}

// The fields of a document that hold text from outside Lawcheck; its own fields, such as schema, code, the ids and the counts, stay as they are.
const OUTSIDE_FIELDS = new Set(['file', 'files', 'message', 'base', 'path', 'paths', 'reason', 'what', 'candidates', 'answer', 'text', 'about', 'pattern', 'content', 'why', 'model']);

export function hiddenInJson(text: string, keys: string[]): string {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    // Every text given here is a document Lawcheck printed as JSON; one that does not parse is passed on as it is.
    return text;
  }
  return JSON.stringify(documentWithout(document, keys), null, 2) + '\n';
}

function stringsWithout(value: unknown, keys: string[]): unknown {
  if (typeof value === 'string') return hidden(value, keys);
  return Array.isArray(value) ? value.map((item) => stringsWithout(item, keys)) : value;
}

function documentWithout(value: unknown, keys: string[]): unknown {
  if (Array.isArray(value)) return value.map((item) => documentWithout(item, keys));
  if (value === null || typeof value !== 'object') return value;
  const without = (name: string) => (OUTSIDE_FIELDS.has(name) ? stringsWithout : documentWithout);
  return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, without(name)(item, keys)]));
}
