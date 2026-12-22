import type { Tree } from './git.ts';
import { matchesAny } from './glob.ts';
import { readSource, tokenize } from './source.ts';
import { codeOf, readConstants, type Value } from './constants.ts';
import type { Config, Direction, Judging } from './types.ts';

export function numberFiles(config: Config): string[] {
  return typeof config.numbers === 'string' ? [config.numbers] : config.numbers;
}

// The constants of every numbers file as one table, each with the file it is written in, and the direction stronger gives it.
export type Table = { values: Map<string, Value>; fileOf: Map<string, string>; direction: (key: string) => Direction | null };

function tableOf(texts: Array<[string, string | null]>, config: Config): Table {
  const values = new Map<string, Value>();
  const fileOf = new Map<string, string>();
  const directions = new Map<string, Direction>();
  const prefix = `${config.stronger}.`;
  for (const [file, text] of texts) {
    for (const [key, value] of readConstants(text ?? '')) {
      if (key === config.stronger) continue;
      if (!key.startsWith(prefix)) { values.set(key, value); fileOf.set(key, file); continue; }
      if (value.kind === 'text' && (value.value === 'higher' || value.value === 'lower' || value.value === 'fixed')) directions.set(key.slice(prefix.length), value.value);
    }
  }
  const direction = (key: string): Direction | null => {
    const parts = key.split('.');
    for (let n = parts.length; n > 0; n--) {
      const hit = directions.get(parts.slice(0, n).join('.'));
      if (hit) return hit;
    }
    return null;
  };
  return { values, fileOf, direction };
}

export function numbersOf(tree: Tree, config: Config): Table {
  return tableOf(numberFiles(config).map((file) => [file, tree.read(file)]), config);
}

export function describeValue(v: Value | undefined): string {
  if (!v) return 'absent';
  if (v.kind === 'number') return String(v.value);
  if (v.kind === 'list') return `[${v.items.map((s) => JSON.stringify(s)).join(', ')}]`;
  if (v.kind === 'text') return JSON.stringify(v.value);
  if (v.kind === 'records') return JSON.stringify(v.items);
  return v.text;
}

const shrinkOnly = (config: Config, key: string): string | undefined => config.shrinkOnly.find((name) => key.startsWith(`${name}.`));

function newValues({ config, add }: Judging, was: Table, now: Table): void {
  for (const [key, value] of now.values) {
    const dir = now.direction(key);
    const where = now.fileOf.get(key)!;
    if (value.kind === 'unreadable') {
      if (dir || /^[\d\s_.+\-*/()eE]+$/.test(value.text)) add({ kind: 'number-unreadable', subject: key, where, detail: `not a plain number the guard can compare: ${value.text}` });
      continue;
    }
    if (value.kind === 'number' && !dir) add({ kind: 'number-unclassified', subject: key, where, detail: `${where} gives ${key} no direction: add it to ${config.stronger} as 'higher', 'lower' or 'fixed'` });
    const list = shrinkOnly(config, key);
    if (list && !was.values.has(key) && was.values.size > 0) add({ kind: 'ratchet-grew', subject: `${where}: ${key}`, where, detail: `an entry is added to ${list}, a list that may only shrink` });
  }
}

function weakerValue(was: Table, now: Table, key: string, old: Value & { kind: 'number' }): string | null {
  const value = now.values.get(key)!;
  if (value.kind !== 'number') return `no longer a plain number: ${describeValue(old)} -> ${describeValue(value)}`;
  const from = was.direction(key);
  const to = now.direction(key);
  const dir = from ?? to;
  if (from && to && to !== from) return `its direction changed: ${from} -> ${to} is stronger`;
  if (dir && (dir === 'fixed' ? value.value !== old.value : dir === 'higher' ? value.value < old.value : value.value > old.value)) return `${old.value} -> ${value.value} (${dir === 'fixed' ? 'a fixed value' : `${dir} is stronger`})`;
  return null;
}

// Every number compared with the merge base: added ones need a direction, and a removed, unreadable, turned or weaker one lowers a threshold. Then the code of each numbers file.
export function numberChecks(ctx: Judging): { before: Table; after: Table } {
  const { config, before, after, add } = ctx;
  const was = numbersOf(before, config);
  const now = numbersOf(after, config);
  newValues(ctx, was, now);
  for (const [key, old] of was.values) {
    if (old.kind !== 'number') continue;
    const where = was.fileOf.get(key)!;
    if (!now.values.has(key)) { if (!shrinkOnly(config, key)) add({ kind: 'threshold-lowered', subject: key, where, detail: `removed (was ${describeValue(old)})` }); continue; }
    const detail = weakerValue(was, now, key, old as Value & { kind: 'number' });
    if (detail !== null) add({ kind: 'threshold-lowered', subject: key, where, detail });
  }
  for (const file of numberFiles(config)) {
    const oldText = before.read(file);
    const newText = after.read(file);
    if (oldText !== null && newText !== null && codeOf(oldText) !== codeOf(newText)) add({ kind: 'threshold-lowered', subject: file, where: file, detail: "its code changed: what is not a number the guard reads, such as a function that picks a budget, can raise a budget that no number shows" });
  }
  return { before: was, after: now };
}

type Named = Map<string, { count: number; value: number }>;
type Scope = { budgets: number[]; names: Named };
type Literal = { type: 'string' | 'template'; value: string; dynamic?: boolean };

const lowerTime = (values: Table, name: string): number | null => {
  const named = values.values.get(name);
  return named?.kind === 'number' && name.endsWith('_MS') && values.direction(name) === 'lower' ? named.value : null;
};

// The times of the table that a text names in strings, a name split by + included.
function budgetsOf(text: string, values: Table): number[] {
  const found: number[] = [];
  const tokens = tokenize(text);
  const literal = (t: (typeof tokens)[number] | undefined): t is Extract<(typeof tokens)[number], Literal> => t !== undefined && (t.type === 'string' || (t.type === 'template' && !t.dynamic));
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k]!;
    if (!literal(t)) continue;
    let name = t.value;
    while (tokens[k + 1]?.type === 'punct' && tokens[k + 1]!.value === '+' && literal(tokens[k + 2])) {
      name += (tokens[k + 2] as { value: string }).value;
      k += 2;
    }
    const ms = lowerTime(values, name);
    if (ms !== null) found.push(ms);
  }
  return found;
}

// The times of the table that a text names as bare names, outside import lines, with how often.
function namesOf(text: string, values: Table): Named {
  const found: Named = new Map();
  const tokens = tokenize(text);
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k]!;
    if (t.type !== 'name') continue;
    if (t.value === 'import' && !(tokens[k - 1]?.type === 'punct' && tokens[k - 1]!.value === '.') && !(tokens[k + 1]?.type === 'punct' && ['(', '.'].includes(tokens[k + 1]!.value))) {
      while (k < tokens.length && tokens[k]!.type !== 'string') k++;
      continue;
    }
    const ms = lowerTime(values, t.value);
    if (ms !== null) found.set(t.value, { count: (found.get(t.value)?.count ?? 0) + 1, value: ms });
  }
  return found;
}

function joined(x: Scope, y: Scope): Scope {
  const names: Named = new Map(x.names);
  for (const [name, used] of y.names) names.set(name, { count: (names.get(name)?.count ?? 0) + used.count, value: used.value });
  return { budgets: [...x.budgets, ...y.budgets], names };
}

// The times each test of a file names, and under '' those the file names outside its tests.
function namedBudgets(text: string, table: Table, src: ReturnType<typeof readSource> | undefined): Map<string, Scope> {
  const out = new Map<string, Scope>();
  const scope = (body: string): Scope => ({ budgets: budgetsOf(body, table), names: namesOf(body, table) });
  if (!src) return out.set('', scope(text));
  let outside = text;
  for (const t of src.tests) {
    const seen = out.get(t.id);
    out.set(t.id, seen ? joined(seen, scope(t.body)) : scope(t.body));
    outside = outside.replace(t.body, '');
  }
  return out.set('', scope(outside));
}

type Rise = { from: number; to: number; name?: string };

function risen(now: number[], was: number[], defaultRun: number): Rise | null {
  const n = Math.max(now.length, was.length);
  const ranked = (list: number[]): number[] => [...list, ...Array.from({ length: n - list.length }, () => defaultRun)].sort((x, y) => y - x);
  const after = ranked(now);
  const before = ranked(was);
  for (let k = 0; k < n; k++) if (after[k]! > before[k]!) return { from: before[k]!, to: after[k]! };
  return null;
}

function risenByName(now: Named, was: Named, defaultRun: number): Rise | null {
  const dropped = [...was].filter(([name, w]) => (now.get(name)?.count ?? 0) < w.count).map(([, w]) => w.value);
  const baseline = dropped.length > 0 ? Math.max(...dropped) : Math.max(defaultRun, ...[...was.values()].map((w) => w.value));
  const added = [...now].filter(([name]) => !was.has(name)).sort(([, x], [, y]) => y.value - x.value)[0];
  return added && added[1].value > baseline ? { from: baseline, to: added[1].value, name: added[0] } : null;
}

// The first test of a file, or the file outside its tests, that names a larger time than it did; a new test is held to the tests the change removes from its file.
function riseIn(nowByTest: Map<string, Scope>, wasByTest: Map<string, Scope>, defaultRun: number): { id: string; was: Scope | undefined; rise: Rise } | null {
  const rises = (now: Scope, was: Scope): Rise | null => risen(now.budgets, was.budgets, defaultRun) ?? risenByName(now.names, was.names, defaultRun);
  const gone = [...wasByTest].filter(([id]) => id !== '' && !nowByTest.has(id));
  for (const [id, now] of nowByTest) {
    const was = wasByTest.get(id);
    const rise = was !== undefined ? rises(now, was) : id !== '' && gone.length > 0 && gone.every(([, list]) => rises(now, list) !== null) ? rises(now, gone[0]![1]) : null;
    if (rise) return { id, was, rise };
  }
  return null;
}

export function budgetChecks(ctx: Judging, tables: { before: Table; after: Table }): void {
  const { config, before, after, add } = ctx;
  const own = numberFiles(config);
  const v = tables.before.values.get('RUN_BUDGET_MS');
  const defaultRun = v?.kind === 'number' ? v.value : 0;
  const budgetFiles = [...after.list()].filter((p) => !own.includes(p) && p.startsWith('tests/') && /\.ts$/.test(p) && !matchesAny(p, config.paths.guard)).sort();
  for (const file of budgetFiles) {
    const from = ctx.renamedFrom.get(file) ?? file;
    if (before.read(from) === null) continue;
    const src = ctx.afterSources.get(file);
    const nowByTest = namedBudgets(after.read(file) ?? '', tables.after, src);
    const wasByTest = namedBudgets(before.read(from) ?? '', tables.before, src ? ctx.beforeSources.get(from) ?? readSource(before.read(from) ?? '') : undefined);
    const found = riseIn(nowByTest, wasByTest, defaultRun);
    if (found === null) continue;
    const { id, was, rise } = found;
    add({ kind: 'threshold-lowered', subject: file, where: file, detail: `${id ? `the test ${JSON.stringify(id)}` : 'the file outside its tests'} names a larger budget${was === undefined ? ' than any test this change removes from the file' : ''}: ${rise.from} ms -> ${rise.to} ms${rise.name ? ` (${rise.name})` : ''}, a time of ${own[0]} that a test or the harness picks` });
  }
}
