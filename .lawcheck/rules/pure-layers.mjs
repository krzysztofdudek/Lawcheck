import { bare } from './lib/code.mjs';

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
const AMBIENT = [
  { found: [/(?:(?<![\w$.])|(?<=\.\.\.))process(?![\w$])/], what: 'reads process' },
  { found: [/(?<![\w$.])globalThis(?![\w$])/], what: 'reads globalThis' },
  { found: [/(?<![\w$.])console(?![\w$])/], what: 'uses console' },
  { found: [/(?<![\w$.])fetch\s*\(/], what: 'calls fetch' },
  { found: CLOCK, what: 'reads the clock' },
  { found: RANDOM, what: 'draws a random number' },
  { found: [/(?<![\w$.])set(?:Timeout|Interval|Immediate)\s*\(/], what: 'starts a timer' },
];

// The programs and the adapters are where the clock and the system are read.
const OUTSIDE = [/^src\/adapters\//, /^src\/(?:runner|guard|parser)\//, /^src\/[^/]+\.c?ts$/];

export function check({ files: [file] }) {
  if (OUTSIDE.some((outside) => outside.test(file.path))) return [];
  const article = /^(?:[aeio]|u(?!se))/.test(file.type) ? 'an' : 'a';
  return file.lines.flatMap((text, index) => {
    const code = bare(text);
    return AMBIENT.filter(({ found }) => found.some((pattern) => pattern.test(code))).map(({ what }) => ({
      line: index + 1,
      message: `${what}; ${article} ${file.type} module takes what it needs as an argument`,
    }));
  });
}
