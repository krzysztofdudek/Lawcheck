import { bare } from './lib/code.mjs';
import { outsideNames } from './lib/names.mjs';
import { fieldOf, rootOf, textOf } from './lib/tree.mjs';

const CLOCK = [
  /(?<![\w$.])Date\s*\.\s*now(?![\w$])/,
  /(?<![\w$.])new\s+Date\s*\(\s*\)/,
  /(?<![\w$.])(?<!new\s+)Date\s*\(/,
  /\}\s*=\s*Date(?![\w$])/,
  /(?<![\w$.])performance(?![\w$])/,
];
const RANDOM = [
  /(?<![\w$.])Math\s*\.\s*random\s*\(/,
  /(?<![\w$])(?:randomUUID|getRandomValues|randomBytes|randomInt|randomFill|randomFillSync)\s*\(/,
];
const TIMER = 'starts a timer';
const RANDOM_NUMBER = 'draws a random number';
const CLOCK_READ = 'reads the clock';
const AMBIENT = [
  { found: [/(?:(?<![\w$.])|(?<=\.\.\.))process(?![\w$])/], what: 'reads process' },
  { found: [/(?<![\w$.])globalThis(?![\w$])/], what: 'reads globalThis' },
  { found: [/(?<![\w$.])console(?![\w$])/], what: 'uses console' },
  { found: [/(?<![\w$.])fetch\s*\(/], what: 'calls fetch' },
  { found: CLOCK, what: CLOCK_READ },
  { found: RANDOM, what: RANDOM_NUMBER },
  { found: [/(?<![\w$.])set(?:Timeout|Interval|Immediate)\s*\(/], what: TIMER },
];

// What each name gives under any other name the file gives it. An object is refused whole when the file hands it on, and by the one member that is refused when the file only takes a member.
const TAKEN = new Map([
  ...['setTimeout', 'setInterval', 'setImmediate'].map((name) => [name, { what: TIMER }]),
  ...['randomUUID', 'getRandomValues', 'randomBytes', 'randomInt', 'randomFill', 'randomFillSync'].map((name) => [name, { what: RANDOM_NUMBER }]),
  ['performance', { what: CLOCK_READ }],
  ['process', { what: 'reads process' }],
  ['console', { what: 'uses console' }],
  ['navigator', { what: 'reads navigator' }],
  ['Date', { what: CLOCK_READ, member: 'now' }],
  ['Temporal', { what: CLOCK_READ, member: 'Now' }],
  ['Math', { what: RANDOM_NUMBER, member: 'random' }],
  ['AbortSignal', { what: TIMER, member: 'timeout' }],
  // A format made without a time zone takes the machine's, and format() without a date takes the present.
  ['Intl', { what: CLOCK_READ, member: 'DateTimeFormat' }],
]);

function isRefused({ member }, { node, parent }, text) {
  if (member === undefined) return true;
  if (parent.type === 'member_expression' && fieldOf(parent, 'object') === node) return textOf(fieldOf(parent, 'property'), text) === member;
  // new Date(at) is made from its argument, and new Date and new Date() from the clock.
  if (parent.type === 'new_expression') return !fieldOf(parent, 'arguments')?.children.some((child) => child.named && child.type !== 'comment');
  // A test with instanceof takes nothing from the object.
  return parent.type !== 'binary_expression';
}

function takenUnderAnyName(root, text) {
  const taken = outsideNames(root, text).filter((at) => TAKEN.has(at.name) && isRefused(TAKEN.get(at.name), at, text));
  return taken.map(({ name, node }) => ({ line: node.line, what: TAKEN.get(name).what }));
}

// The programs and the adapters are where the clock and the system are read.
const OUTSIDE = [/^src\/adapters\//, /^src\/(?:runner|guard|parser)\//, /^src\/[^/]+\.c?ts$/];

export async function check({ files: [file] }) {
  if (OUTSIDE.some((outside) => outside.test(file.path))) return [];
  const article = /^(?:[aeio]|u(?!se))/.test(file.type) ? 'an' : 'a';
  const written = file.lines.flatMap((text, index) => {
    const code = bare(text);
    return AMBIENT.filter(({ found }) => found.some((pattern) => pattern.test(code))).map(({ what }) => ({ line: index + 1, what }));
  });
  const root = await rootOf(file);
  const all = [...written, ...(root === null ? [] : takenUnderAnyName(root, file.text))];
  const once = new Map(all.map((found) => [`${found.line} ${found.what}`, found]));
  return [...once.values()].map(({ line, what }) => ({ line, message: `${what}; ${article} ${file.type} module takes what it needs as an argument` }));
}
