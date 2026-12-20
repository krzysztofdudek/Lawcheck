import type { Tree } from './git.ts';
import { existed, keyOf, shown, type Snapshot } from './snapshot.ts';
import { tokenize, type Token } from './source.ts';
import { count, type Judging } from './types.ts';

type Entry = { id: string; promise: string; file: string; find: string; replace: string; killedBy: string };

export function readList(text: string | null): Entry[] | null {
  if (text === null) return [];
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed as Entry[];
  } catch {
    return null;
  }
}

// Why an entry that names another file does more than follow its code there, or null when it only follows it.
function notFollowed(entry: Entry, kept: Entry, after: Tree): string | null {
  if (JSON.stringify({ ...kept, file: entry.file }) !== JSON.stringify(entry)) return 'more than its file changed';
  if (after.read(entry.file)?.includes(entry.find)) return `${entry.file} still holds its find text`;
  const hits = (after.read(kept.file) ?? '').split(entry.find).length - 1;
  return hits === 1 ? null : `its find text occurs ${hits} times in ${kept.file}, not once`;
}

function removedEntry({ config, after, add }: Judging, snaps: { before: Snapshot; after: Snapshot }, entry: Entry): void {
  const promise = keyOf(entry.promise);
  const code = after.read(entry.file);
  const guardGone = code === null || !code.includes(entry.find);
  const promiseGone = existed(snaps.before, promise) && !existed(snaps.after, promise);
  if (guardGone && promiseGone) {
    add({ kind: 'sabotage-removed', subject: entry.id, where: config.sabotage, detail: `removed with the code it breaks and its promise ${shown(promise)}`, promise });
    return;
  }
  const missing = [!guardGone ? `${entry.file} still holds the code it breaks` : '', !promiseGone ? `its promise ${shown(promise)} ${existed(snaps.after, promise) ? 'still exists' : 'did not exist on the merge base'}` : ''].filter(Boolean).join('; ');
  add({ kind: 'sabotage-guard-kept', subject: entry.id, where: config.sabotage, detail: `an entry of the sabotage list is removed only with the guard it breaks and with its promise: ${missing}` });
}

export function sabotageChecks(ctx: Judging, snaps: { before: Snapshot; after: Snapshot }): void {
  const { config, before, after, add } = ctx;
  const listBefore = readList(before.read(config.sabotage));
  const listAfter = readList(after.read(config.sabotage));
  if (listAfter === null) {
    add({ kind: 'list-unreadable', subject: config.sabotage, where: config.sabotage, detail: 'the sabotage list is not a JSON array' });
    return;
  }
  const now = new Map(listAfter.map((e) => [e.id, e]));
  for (const entry of listBefore ?? []) {
    const kept = now.get(entry.id);
    if (!kept) removedEntry(ctx, snaps, entry);
    else if (JSON.stringify(kept) !== JSON.stringify(entry)) {
      const why = notFollowed(entry, kept, after);
      if (why !== null) add({ kind: 'sabotage-changed', subject: entry.id, where: config.sabotage, detail: `entry changed: ${JSON.stringify(entry)} -> ${JSON.stringify(kept)}; it does not only follow its code to another file: ${why}` });
    }
  }
}

function namedLists({ add }: Judging, file: string, texts: { old: string; now: string }, lists: string[]): void {
  for (const name of lists) {
    const was = listEntries(texts.old, name);
    if (was === null) continue;
    const now = listEntries(texts.now, name);
    if (now === null) { add({ kind: 'list-unreadable', subject: `${file} ${name}`, where: file, detail: `${name} may only shrink, and ${file} no longer declares it` }); continue; }
    const left = count(was, (e) => e);
    for (const entry of now) {
      const n = left.get(entry) ?? 0;
      if (n > 0) { left.set(entry, n - 1); continue; }
      add({ kind: 'ratchet-grew', subject: `${file} ${name}: ${entry}`, where: file, detail: `${name} may only shrink, and this change adds ${JSON.stringify(entry)}` });
    }
  }
}

function jsonList(text: string | null): unknown[] | null {
  try { const v = JSON.parse(text ?? 'null') as unknown; return Array.isArray(v) ? v : null; } catch { return null; }
}

function jsonRatchet({ after, add }: Judging, file: string, old: string): void {
  const was = jsonList(old);
  const now = jsonList(after.read(file));
  if (!was || !now) { if (!now) add({ kind: 'list-unreadable', subject: file, where: file, detail: `${file} may only shrink, and it is not a JSON array here` }); return; }
  const left = count(was, (e) => JSON.stringify(e));
  for (const entry of now) {
    const key = JSON.stringify(entry);
    const n = left.get(key) ?? 0;
    if (n > 0) { left.set(key, n - 1); continue; }
    const named = entry as { id?: unknown; case?: unknown };
    const id = typeof named?.id === 'string' ? named.id : typeof named?.case === 'string' ? named.case : key;
    add({ kind: 'ratchet-grew', subject: `${file}: ${id}`, where: file, detail: `an entry is added to a list that may only shrink: ${key}` });
  }
}

// The lists that may only shrink: a JSON file that is one list, or named lists in a file of code.
export function ratchetChecks(ctx: Judging): void {
  const { config, before, after } = ctx;
  for (const ratchet of config.ratchets) {
    const file = typeof ratchet === 'string' ? ratchet : ratchet.file;
    const old = before.read(file);
    if (old === null) continue;
    if (typeof ratchet === 'string') jsonRatchet(ctx, file, old);
    else namedLists(ctx, file, { old, now: after.read(file) ?? '' }, ratchet.lists);
  }
}

const isPunct = (tok: Token | undefined, chars: string): boolean => tok?.type === 'punct' && chars.includes(tok.value);
const isName = (tok: Token | undefined, names: string[]): boolean => tok?.type === 'name' && names.includes(tok.value);

function declaration(tokens: Token[], name: string): number {
  for (let k = 0; k + 2 < tokens.length; k++) {
    if (!isName(tokens[k], ['const', 'let', 'var']) || !isName(tokens[k + 1], [name])) continue;
    let m = k + 2;
    while (m < tokens.length && !(tokens[m]!.type === 'punct' && tokens[m]!.value === '=')) m++;
    return m;
  }
  return -1;
}

function closing(tokens: Token[], open: number): number {
  let inner = 1;
  let e = open + 1;
  while (e < tokens.length && inner > 0) {
    if (isPunct(tokens[e], '([{')) inner++;
    else if (isPunct(tokens[e], ')]}')) inner--;
    e++;
  }
  return e - 1;
}

export function listEntries(text: string, name: string): string[] | null {
  const tokens = tokenize(text);
  const m = declaration(tokens, name);
  if (m < 0) return null;
  const out: string[] = [];
  let depth = 0;
  for (let j = m + 1; j < tokens.length; j++) {
    const tok = tokens[j]!;
    if (isPunct(tok, '([{')) depth++;
    else if (isPunct(tok, ')]}')) depth--;
    else if (depth === 0 && isPunct(tok, ';')) break;
    if (depth === 0 && isName(tok, ['const', 'let', 'var', 'export', 'function', 'test'])) break;
    if (isPunct(tok, '{') && isPunct(tokens[j - 1], '[,')) {
      const end = closing(tokens, j);
      out.push(text.slice(tok.start, tokens[end]!.end).replace(/\s+/g, ' '));
      depth--;
      j = end;
      continue;
    }
    if (tok.type === 'string' || tok.type === 'template') out.push(tok.value);
  }
  return out;
}

