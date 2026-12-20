import type { Tree } from './git.ts';
import { matchesAny } from './glob.ts';
import { leadingRows } from './snapshot.ts';
import { namePattern, readSource, type Marker, type TestCall } from './source.ts';
import { readConstants } from './constants.ts';
import { count, type Config, type Judging, type Sources } from './types.ts';

export function testFiles(tree: Tree, config: Config): string[] {
  return [...tree.list()].filter((p) => matchesAny(p, config.tests)).sort();
}

export function sources(tree: Tree, config: Config): Sources {
  return new Map(testFiles(tree, config).map((f) => [f, readSource(tree.read(f) ?? '', [config.platformReasons.call])]));
}

export function removedTests({ beforeSources, afterSources, add }: Judging): void {
  const idsBefore = new Map<string, { file: string; line: number; dynamic: boolean; n: number }>();
  for (const [file, src] of beforeSources) for (const t of src.tests) {
    const known = idsBefore.get(t.id);
    if (known) known.n++;
    else idsBefore.set(t.id, { file, line: t.line, dynamic: t.dynamic, n: 1 });
  }
  const idsAfter = count([...afterSources.values()].flatMap((s) => s.tests), (t) => t.id);
  for (const [id, info] of idsBefore) {
    const left = idsAfter.get(id) ?? 0;
    if (left >= info.n) continue;
    add({ kind: 'test-removed', subject: id, where: `${info.file}:${info.line}`, detail: left === 0 ? 'removed or renamed' : `${info.n - left} of ${info.n} tests of this name removed`, testId: id });
  }
}

export type Reasons = { reasons: Set<string>; parts: Set<string>; found: boolean; wholeSkips: Array<{ file: string; test: string; platform: string }> };

export function platformReasons(tree: Tree, config: Config): Reasons {
  const text = tree.read(config.platformReasons.file);
  const out: Reasons = { reasons: new Set<string>(), parts: new Set<string>(), found: false, wholeSkips: [] };
  if (text === null) return out;
  const value = readConstants(text).get(config.platformReasons.export);
  if (!value) return out;
  out.found = true;
  if (value.kind === 'list') value.items.forEach((s) => out.reasons.add(s));
  if (value.kind === 'records') {
    for (const entry of value.items) {
      if (typeof entry.reason === 'string') out.reasons.add(entry.reason);
      if (typeof entry.part === 'string') out.parts.add(entry.part);
      if (entry.part === 'the whole test' && typeof entry.file === 'string' && typeof entry.test === 'string' && typeof entry.platform === 'string') out.wholeSkips.push({ file: entry.file, test: entry.test, platform: entry.platform });
    }
  }
  return out;
}

function isPlatformSkip(marker: Marker, reasons: { reasons: Set<string> }, config: Config, text: string): boolean {
  if (marker.strings.some((s) => reasons.reasons.has(s))) return true;
  const call = config.platformReasons.call;
  if (marker.text.includes(`${call}(`)) return true;
  const id = /^[A-Za-z_$][\w$]*$/.exec(marker.text.trim())?.[0];
  return id !== undefined && new RegExp(`\\b(?:const|let)\\s+${id.replace(/\$/g, '\\$')}\\s*=\\s*${call}\\(`).test(text);
}

function markerWeakening(ctx: Judging, reasons: Reasons, file: string, marker: Marker): void {
  const { config, after, add } = ctx;
  const where = `${file}:${marker.line}`;
  if (marker.kind === 'only') add({ kind: 'only-added', subject: marker.text, where, detail: 'only never passes: it hides every other test of the file' });
  else if (marker.kind === 'todo') add({ kind: 'todo-added', subject: marker.text, where, detail: 'todo never passes: a todo test counts as green while it fails' });
  else if (marker.kind === 'platform') {
    const part = marker.strings[0];
    if (part === undefined || !reasons.parts.has(part)) {
      add({ kind: 'skip-unlisted', subject: marker.text, where, detail: `${part === undefined ? 'the part is not a plain string' : `the part ${JSON.stringify(part)} has no entry`} in ${config.platformReasons.export} of ${config.platformReasons.file} on the base; an entry there comes first, in a change of its own` });
    }
  } else if (!isPlatformSkip(marker, reasons, config, after.read(file) ?? '')) {
    add({
      kind: 'skip-unlisted',
      subject: marker.text,
      where,
      detail: reasons.found
        ? `a skip passes only with a reason from ${config.platformReasons.call}(<part>), whose part has an entry in ${config.platformReasons.export} of ${config.platformReasons.file} on the base`
        : `a skip passes only with a platform reason of the harness's list, and the base has no ${config.platformReasons.export} in ${config.platformReasons.file}`,
    });
  }
}

// Every marker a test file gains: only, todo, and a skip without a listed platform reason.
export function addedMarkers(ctx: Judging, reasons: Reasons): void {
  for (const [file, src] of ctx.afterSources) {
    const old = ctx.beforeSources.get(ctx.renamedFrom.get(file) ?? file);
    const had = count(old?.markers ?? [], (m) => `${m.kind}\0${m.text}`);
    const seen = new Map<string, number>();
    for (const marker of src.markers) {
      const key = `${marker.kind}\0${marker.text}`;
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      if (n > (had.get(key) ?? 0)) markerWeakening(ctx, reasons, file, marker);
    }
  }
}

type Selected = Array<{ file: string; test: string; systems: string[] }>;

function platformTests(tree: Tree, config: Config): Selected | null {
  const value = readConstants(tree.read(config.selection.tests.file) ?? '').get(config.selection.tests.export);
  if (!value) return null;
  if (value.kind !== 'records') return [];
  return value.items.map((e) => ({ file: String(e.file ?? ''), test: String(e.test ?? ''), systems: Array.isArray(e.systems) ? e.systems : [] }));
}

function platformPromises(tree: Tree, config: Config): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const prefix = `${config.selection.promises.export}.`;
  for (const [key, value] of readConstants(tree.read(config.selection.promises.file) ?? '')) {
    if (!key.startsWith(prefix) || !key.endsWith('.systems') || value.kind !== 'list') continue;
    out.set(key.slice(prefix.length, -'.systems'.length), value.items);
  }
  return out;
}

function carries(name: string, id: string): boolean {
  const row = /^tests? (\d+)$/.exec(id);
  if (row) return leadingRows(name).has(row[1]!);
  return new RegExp(`(^|[^\\w-])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w-]|$)`).test(name);
}

// A test that carries a promise which behaves differently on a system, and that the selection does not run there per push.
function unlisted(ctx: Judging, selected: Selected, promises: Map<string, Set<string>>): void {
  const { config, add } = ctx;
  const skips = platformReasons(ctx.after, config).wholeSkips;
  const matches = (t: TestCall, name: string): boolean => name === t.top.id || (t.top.dynamic && namePattern(t.top.id, true).test(name));
  const runs = (file: string, t: TestCall, system: string): boolean =>
    skips.some((skip) => skip.file === file && skip.platform === system && matches(t, skip.test))
    || selected.some((e) => e.file === file && e.systems.includes(system) && matches(t, e.test));
  for (const [file, src] of ctx.afterSources) {
    if (matchesAny(file, config.selection.nightly)) continue;
    const carried = src.tests.flatMap((t) => [...promises].filter(([id]) => carries(t.id, id)).map(([id, systems]) => ({ t, id, systems })));
    for (const { t, id, systems } of carried) for (const system of [...systems].filter((sys) => !runs(file, t, sys))) {
      add({ kind: 'platform-unlisted', subject: `${file} > ${t.top.id} on ${system}`, where: `${file}:${t.line}`, detail: `"${t.id}" carries ${id}, which behaves differently on ${system}, and ${config.selection.tests.export} in ${config.selection.tests.file} does not run its test there per push` });
    }
  }
}

export function platformChecks(ctx: Judging): void {
  const { config, before, after, add } = ctx;
  const testsBefore = platformTests(before, config);
  const testsAfter = platformTests(after, config);
  const selectionFile = config.selection.tests.file;
  const triples = (list: Selected | null): Set<string> => new Set((list ?? []).flatMap((e) => e.systems.map((s) => `${e.file} > ${e.test} on ${s}`)));
  const tripleAfter = triples(testsAfter);
  for (const t of triples(testsBefore)) if (!tripleAfter.has(t)) add({ kind: 'platform-narrowed', subject: t, where: selectionFile, detail: `${t.split(' on ').pop()} no longer runs this test per push: it moves to Linux only` });
  const promisesBefore = platformPromises(before, config);
  const promisesAfter = platformPromises(after, config);
  for (const [id, systems] of promisesBefore) for (const s of systems) if (!(promisesAfter.get(id) ?? []).includes(s)) add({ kind: 'platform-narrowed', subject: `promise ${id} on ${s}`, where: config.selection.promises.file, detail: `${id} is no longer a promise that behaves differently on ${s}` });
  if (testsAfter === null) return;
  const promises = new Map<string, Set<string>>();
  for (const map of [promisesBefore, promisesAfter]) for (const [id, systems] of map) promises.set(id, new Set([...(promises.get(id) ?? []), ...systems]));
  unlisted(ctx, testsAfter, promises);
}
