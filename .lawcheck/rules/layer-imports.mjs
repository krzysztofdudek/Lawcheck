import { bare, importsOf, isOutside } from './lib/code.mjs';

const NODE = 'node:*';
const RUNES = ['@chrisdudek/runes/ast', '@chrisdudek/runes/grammars', '@chrisdudek/runes/relations', 'web-tree-sitter'];
const RUNNER = ['node:async_hooks', 'node:module', 'node:url'];
const ROWS = {
  source: [],
  tool: ['node:fs', 'node:os', 'node:path', 'node:url', 'node:worker_threads'],
  runner: RUNNER,
  'runner-unmoved': RUNNER,
  guard: ['node:fs', 'node:path'],
  parser: ['node:fs', 'node:path', 'node:url', 'node:worker_threads', ...RUNES],
  protocol: [],
  core: [],
  text: ['node:path'],
  report: [],
  'law-model': ['yaml'],
  settings: ['yaml'],
  uses: [],
  waivers: [],
  'rule-answers': [],
  review: ['node:crypto'],
  judgement: [],
  output: [],
  adapter: [],
  'own-files': ['node:fs', 'node:path', 'node:url'],
  machine: ['node:fs', 'node:os', 'node:path'],
  disk: ['node:fs', 'node:path'],
  processes: ['node:child_process', 'node:crypto', 'node:fs', 'node:os', 'node:path', 'node:url', 'node:worker_threads'],
  git: ['node:fs', 'node:os', 'node:path', 'node:worker_threads'],
  'rule-host': ['node:fs', 'node:path', 'node:stream', 'node:url'],
  readers: ['node:crypto', 'node:fs', 'node:path', 'node:url', 'node:v8', 'node:vm', 'node:worker_threads', ...RUNES],
  'verdict-store': ['node:crypto', 'node:fs', 'node:path'],
  providers: ['node:crypto', 'node:fs', 'node:os', 'node:path'],
  step: [],
  opening: ['node:path'],
  running: ['node:path', 'node:timers/promises'],
  command: ['node:path'],
  plugin: [NODE],
  'plugin-program': [NODE],
  'plugin-event': [NODE],
  'plugin-part': [NODE],
  'plugin-unmoved': [NODE],
  'build-script': [NODE, '@chrisdudek/runes/grammars'],
  'law-code': ['node:fs', 'node:path'],
  'law-rule': ['node:fs', 'node:path'],
  'law-part': ['node:fs', 'node:path'],
};
const BESIDE_SOURCE = ['plugin', 'plugin-program', 'plugin-event', 'plugin-part', 'plugin-unmoved', 'build-script', 'law-code', 'law-rule', 'law-part'];
const DOORS = [
  { what: /^node:child_process$/, types: ['processes'] },
  { what: /^node:worker_threads$/, types: ['tool', 'parser', 'processes', 'git', 'readers'] },
  { what: /^(?:@chrisdudek\/runes\/.*|web-tree-sitter)$/, types: ['parser', 'readers'] },
  { what: /^node:(?:cluster|process|console)$/, types: [] },
];
const GLOBAL_DOORS = [
  { call: /(?:(?<![\w$.])|(?<![\w$])globalThis\s*\.\s*)fetch\s*\(/, name: 'fetch', types: ['providers'] },
  { call: /(?<![\w$])getBuiltinModule(?![\w$])/, name: 'getBuiltinModule', types: ['runner', 'runner-unmoved'] },
];

function holders(types) {
  return types.length === 0 ? 'no type of src/ does' : `only ${types.join(', ')} may, so go through ${types.length === 1 ? 'it' : 'one of them'}`;
}

function refusal(module, typeOnly, type, row) {
  const door = BESIDE_SOURCE.includes(type) ? undefined : DOORS.find(({ what }) => what.test(module));
  if (door !== undefined && !door.types.includes(type)) return `imports ${module}${typeOnly ? ' for a type' : ''}; ${holders(door.types)}`;
  if (row.includes(module) || (row.includes(NODE) && module.startsWith('node:'))) return null;
  return `imports ${module}, which ${type} may not; it may import from outside: ${row.length === 0 ? 'nothing' : row.join(', ')}`;
}

function globalsUsed(file) {
  if (BESIDE_SOURCE.includes(file.type)) return [];
  const closed = GLOBAL_DOORS.filter(({ types }) => !types.includes(file.type));
  return file.lines.flatMap((text, index) => {
    const code = bare(text);
    const called = closed.filter(({ call }) => call.test(code));
    return called.map(({ name, types }) => ({ line: index + 1, message: `calls ${name}; ${holders(types)}` }));
  });
}

export function check({ files: [file] }) {
  const row = ROWS[file.type];
  if (row === undefined) return [{ message: `the type ${file.type} has no row in .lawcheck/rules/layer-imports.mjs; add one that names what it may import from outside` }];
  const findings = globalsUsed(file);
  for (const { line, module, typeOnly } of importsOf(file.text)) {
    const message = isOutside(module) ? refusal(module, typeOnly, file.type, row) : null;
    if (message !== null) findings.push({ line, message });
  }
  return findings;
}
