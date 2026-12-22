import type { Tree } from './git.ts';
import { matchesAny } from './glob.ts';
import { invariantRows, rulings, type Row } from './markdown.ts';
import { leadingTestNumbers } from './names.ts';
import type { Config } from './types.ts';

// rows and findings come from the names of the tests: 'test 12' and 'S3-1' at the start of a name. Each maps to the names that carry it, so a change that removes or renames such a test changes its anchor.
export type Snapshot = {
  tree: Tree;
  rows: Map<string, string[]>;
  invariants: Map<string, string[]>;
  findings: Map<string, string[]>;
  rulings: Set<string>;
  runes: string | null;
};

function group(rows: Row[], into: Map<string, string[]>): void {
  for (const row of rows) {
    const list = into.get(row.key) ?? [];
    list.push(row.text);
    into.set(row.key, list);
  }
}

export function specFiles(tree: Tree, config: Config): string[] {
  return [...tree.list()].filter((p) => matchesAny(p, config.specs) && p !== config.rulings).sort();
}

export function snapshot(tree: Tree, config: Config, names: string[]): Snapshot {
  const invariants = new Map<string, string[]>();
  for (const file of specFiles(tree, config)) group(invariantRows(tree.read(file) ?? ''), invariants);
  const rows = new Map<string, string[]>();
  const findings = new Map<string, string[]>();
  for (const name of [...names].sort()) {
    for (const row of leadingRows(name)) group([{ key: `row ${row}`, text: name, line: 0 }], rows);
    const finding = /^(S\d+-\d+)(?![\w-])/.exec(name)?.[1];
    if (finding) group([{ key: finding, text: name, line: 0 }], findings);
  }
  let runes: string | null = null;
  try {
    const pkg = JSON.parse(tree.read('package.json') ?? '{}') as { dependencies?: { [k: string]: string }; devDependencies?: { [k: string]: string } };
    runes = pkg.dependencies?.[config.runes] ?? pkg.devDependencies?.[config.runes] ?? null;
  } catch {
    runes = null;
  }
  return { tree, rows, invariants, findings, rulings: rulings(tree.read(config.rulings) ?? ''), runes };
}

export function same(a: string[] | undefined, b: string[] | undefined): boolean {
  return JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
}

// The test numbers a name leads with, 'test 12' or 'tests 306 and 307'; tests/contract/spec-map.ts and testIds of tests/harness/promises.ts read them through the same function.
export function leadingRows(name: string): Set<string> {
  return new Set(leadingTestNumbers(name));
}

// Older rows of tests/weakenings.md and older sabotage entries write a test number as 'row N'; the key of both spellings stays 'row N'.
export function keyOf(text: string): string {
  const row = /^(?:row|test)\s+(\d+)$/i.exec(text);
  return row ? `row ${row[1]}` : String(text);
}

export function shown(key: string): string {
  return key.replace(/^row /, 'test ');
}

export function namedIn(id: string): Set<string> {
  const out = new Set<string>();
  for (const m of id.matchAll(/\btests?\s+(\d+(?:\s*(?:,|and|to)\s*\d+)*)/gi)) {
    for (const n of m[1]!.matchAll(/\d+/g)) out.add(`row ${n[0]}`);
  }
  for (const m of id.matchAll(/\bI-[A-Za-z0-9][\w-]*/g)) out.add(m[0]);
  for (const m of id.matchAll(/\bS\d+-\d+\b/g)) out.add(m[0]);
  return out;
}

export function existed(snap: Snapshot, key: string): boolean {
  return snap.rows.has(key) || snap.invariants.has(key) || snap.findings.has(key);
}

export function findRowFile(tree: Tree, config: Config, key: string): string {
  for (const file of specFiles(tree, config)) {
    const text = tree.read(file) ?? '';
    const hit = invariantRows(text).find((r) => r.key === key);
    if (hit) return `${file}:${hit.line}`;
  }
  return config.specs.join(', ');
}

