import { createHash } from 'node:crypto';
import type { Change } from './git.ts';
import { globToRegExp } from './glob.ts';
import { RECORD_HEADER, readWeakenings, type Record } from './markdown.ts';
import { describeValue, numberFiles, type Table } from './number-checks.ts';
import { namedIn, same, shown, type Snapshot } from './snapshot.ts';
import type { Scripts } from './change-checks.ts';
import { OWNER_LIKE, PATH_KINDS, RECORD_KINDS, type Config, type Finding, type Judging, type Weakening } from './types.ts';

export function whatMatches(what: string, subject: string, kind: string): boolean {
  if (what === subject) return true;
  if (PATH_KINDS.has(kind) || kind === 'ci-changed') return globToRegExp(what).test(subject);
  return false;
}

function anchorHint(kind: string, config: Config): string {
  if (kind === 'test-removed') return `the test number ('test <n>') or finding ('S<r>-<n>') that the test's name leads with, or a promise ('I-...') it names whose row this change also changes; or 'ruling <n>' of ${config.rulings}; or 'Runes <version>' that this change moves to`;
  if (kind === 'sabotage-removed') return "the entry's promise, removed in this change together with the code the entry breaks";
  if (OWNER_LIKE.has(kind) || kind === 'harness-changed' || kind === 'law-changed' || kind === 'platform-narrowed') return "anything this change really holds: a path it changes, 'test <n>' or 'I-...' it changes, 'ruling <n>', or 'Runes <version>' it moves to";
  return `'test <n>' or 'I-...' that this change adds, changes or removes; or 'ruling <n>' of ${config.rulings}; or 'Runes <version>' that this change moves to`;
}

export type AnchorContext = { before: Snapshot; after: Snapshot; diff: Change[]; config: Config };

type Anchor = { type: 'row' | 'invariant' | 'finding' | 'ruling' | 'runes' | 'path' | 'approves'; key: string; raw: string };

export function approvalHash(items: Array<{ kind: string; subject: string; state?: string }>): string {
  const lines = items.map((w) => `${w.kind}\t${w.subject}\t${w.state ?? ''}`).sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16);
}

export function parseAnchor(raw: string): Anchor | null {
  const text = raw.trim().replace(/^`|`$/g, '');
  let m = /^(?:row|test)\s+(\d+)$/i.exec(text);
  if (m) return { type: 'row', key: `row ${m[1]}`, raw: text };
  if (/^I-[A-Za-z0-9][\w-]*$/.test(text)) return { type: 'invariant', key: text, raw: text };
  if (/^S\d+-\d+$/.test(text)) return { type: 'finding', key: text, raw: text };
  m = /^ruling\s+(\d+)$/i.exec(text);
  if (m) return { type: 'ruling', key: m[1]!, raw: text };
  m = /^approves\s+([0-9a-f]{16})$/.exec(text);
  if (m) return { type: 'approves', key: m[1]!, raw: text };
  m = /^runes\s+v?(\d+\.\d+\.\d+(?:-[\w.]+)?)$/i.exec(text);
  if (m) return { type: 'runes', key: m[1]!, raw: text };
  if (/^[\w.@*-]+(?:\/[\w.@*{},-]+)*(?:#[\w.*-]+)?$/.test(text) && (text.includes('/') || text.includes('.'))) return { type: 'path', key: text.split('#')[0]!, raw: text };
  return null;
}

function label(anchor: Anchor): string {
  return anchor.type === 'row' ? shown(anchor.key) : anchor.raw;
}

function snapshotProblem(anchor: Anchor & { type: 'row' | 'invariant' | 'finding' }, ctx: AnchorContext): string | null {
  const pick = (s: Snapshot): Map<string, string[]> => (anchor.type === 'row' ? s.rows : anchor.type === 'invariant' ? s.invariants : s.findings);
  const a = pick(ctx.before).get(anchor.key);
  const b = pick(ctx.after).get(anchor.key);
  const where = anchor.type === 'invariant' ? ctx.config.specs.join(', ') : 'the names of the tests';
  if (!a && !b) return `the anchor '${label(anchor)}' does not exist in ${where}`;
  if (same(a, b)) return `the anchor '${label(anchor)}' exists, but this change does not add, reword or remove it`;
  return null;
}

function runesProblem(anchor: Anchor, { before, after }: AnchorContext): string | null {
  if (after.runes !== anchor.key) return `the anchor '${anchor.raw}' is not the Runes version of package.json (${after.runes ?? 'none'})`;
  if (before.runes === after.runes) return `the anchor '${anchor.raw}' is the Runes version already on the merge base; this change does not move to it`;
  return null;
}

function anchorProblem(anchor: Anchor, ctx: AnchorContext): string | null {
  if (anchor.type === 'approves') return null;
  if (anchor.type === 'row' || anchor.type === 'invariant' || anchor.type === 'finding') return snapshotProblem({ ...anchor, type: anchor.type }, ctx);
  if (anchor.type === 'ruling') return ctx.after.rulings.has(anchor.key) ? null : `the anchor '${anchor.raw}' is not a ruling of ${ctx.config.rulings} ('## ${anchor.key}. ...' is not there)`;
  if (anchor.type === 'runes') return runesProblem(anchor, ctx);
  const re = globToRegExp(anchor.key);
  return ctx.diff.some((c) => re.test(c.path) || re.test(c.from)) ? null : `the anchor '${anchor.raw}' names no path this change touches`;
}

function approverProblem(record: Record, config: Config): string | null {
  const allowed = config.approvers[record.kind] ?? [];
  const role = Object.entries(config.roles).find(([, pattern]) => new RegExp(pattern, 'i').test(record.approvedBy))?.[0];
  if (!role) return `'${record.approvedBy}' names no approver the configuration knows (${Object.keys(config.roles).map((r) => (r === 'reviewer' ? 'reviewer <agent>' : r)).join(', ')})`;
  if (!allowed.includes(role)) return `${record.kind} needs the approval of ${allowed.join(' or ') || 'nobody the configuration names'}, and ${role} approved it`;
  return null;
}

function permittedAnchors(kind: string): string[] {
  if (OWNER_LIKE.has(kind) || kind === 'harness-changed' || kind === 'law-changed' || kind === 'platform-narrowed') return ['row', 'invariant', 'finding', 'ruling', 'runes', 'path'];
  if (kind === 'test-removed') return ['row', 'invariant', 'finding', 'ruling', 'runes'];
  if (kind === 'sabotage-removed') return ['row', 'invariant', 'finding'];
  return ['row', 'invariant', 'ruling', 'runes'];
}

export function validate(record: Record, ctx: AnchorContext, anchorsOfAnotherChange = false): string[] {
  if (!(RECORD_KINDS as readonly string[]).includes(record.kind)) {
    return [`'${record.kind}' is not a kind the guard knows (${RECORD_KINDS.join(', ')})`];
  }
  const approver = approverProblem(record, ctx.config);
  const why: string[] = approver ? [approver] : [];
  const parts = record.anchor.split(/\s*;\s*/).filter(Boolean);
  const anchors = parts.map(parseAnchor);
  parts.forEach((p, i) => { if (!anchors[i]) why.push(`'${p}' is not an anchor (test <n>, I-..., S<r>-<n>, ruling <n>, Runes <version>, or a path)`); });
  const found = anchors.filter((a): a is Anchor => a !== null);
  if (!anchorsOfAnotherChange) why.push(...found.map((a) => anchorProblem(a, ctx)).filter((p): p is string => p !== null));
  const permitted = permittedAnchors(record.kind);
  if (found.length > 0 && !found.some((a) => permitted.includes(a.type))) why.push(`${record.kind} needs an anchor of another kind: ${anchorHint(record.kind, ctx.config)}`);
  return why;
}

function fitsWeakening(record: Record, w: Weakening): string[] {
  const anchors = record.anchor.split(/\s*;\s*/).map(parseAnchor).filter((a): a is Anchor => a !== null);
  if (w.kind === 'test-removed' && w.testId !== undefined) {
    const named = namedIn(w.testId);
    const strong = anchors.filter((a) => a.type === 'ruling' || a.type === 'runes' || named.has(a.key));
    if (strong.length === 0) return [`the test's name names ${named.size ? [...named].map(shown).join(', ') : 'no test number, invariant or finding'}, and the record anchors ${anchors.map(label).join('; ') || 'nothing'}`];
  }
  if (w.kind === 'sabotage-removed' && w.promise && !anchors.some((a) => a.key === w.promise)) {
    return [`the entry's promise is ${shown(w.promise)}, and the record anchors ${anchors.map(label).join('; ') || 'nothing'}`];
  }
  return [];
}


// Which lines of the ledger the change adds. A line of the base changed or removed is a weakening of its own, and then every line the base did not hold counts as added.
function newLines({ config, add }: Judging, ledgerBefore: string | null, ledgerAfter: string): (line: number, raw: string) => boolean {
  if (ledgerBefore === null) return () => true;
  const kept = ledgerBefore.replace(/\n+$/, '');
  if (ledgerAfter.startsWith(kept)) {
    const keptLines = kept.split('\n').length;
    return (line) => line > keptLines;
  }
  add({ kind: 'weakenings-rewritten', subject: config.weakenings, where: config.weakenings, detail: `${config.weakenings} only grows: a line it held on the merge base was changed or removed` });
  const oldLines = new Set(ledgerBefore.split('\n').map((l) => l.trim()));
  return (_line, raw) => !oldLines.has(raw.trim());
}

export function addedRecords(ctx: Judging): Record[] {
  const { config, before, after, add } = ctx;
  const ledgerBefore = before.read(config.weakenings);
  const ledgerAfter = after.read(config.weakenings) ?? '';
  const ledger = readWeakenings(ledgerAfter);
  const isNew = newLines(ctx, ledgerBefore, ledgerAfter);
  if (ledgerAfter && JSON.stringify(ledger.header) !== JSON.stringify(RECORD_HEADER) && (ledgerBefore === null || readWeakenings(ledgerBefore).header === null)) {
    add({ kind: 'record-invalid', subject: config.weakenings, where: config.weakenings, detail: `its table's header must be | ${RECORD_HEADER.join(' | ')} |` });
  }
  for (const bad of ledger.malformed) if (isNew(bad.line, bad.raw)) add({ kind: 'record-invalid', subject: bad.raw.trim(), where: `${config.weakenings}:${bad.line}`, detail: `not a record: ${bad.why}` });
  return ledger.records.filter((r) => isNew(r.line, r.raw));
}

// What the judgment found, for matching its weakenings with the records.
export interface Settling {
  base: string;
  today: string;
  weakenings: Weakening[];
  added: Record[];
  snaps: { before: Snapshot; after: Snapshot };
  tables: { before: Table; after: Table };
  scripts: Scripts;
}

type Approval = (kind: string, what: string) => string;

type Held = { record: Record; matched: boolean; why: string[]; fromBase?: true };

const ownWord = (config: Config, kind: string): boolean => (config.approvers[kind] ?? []).includes('owner') && !(config.approvers[kind] ?? []).some((r) => r !== 'owner');

// What an owner's record approves: the state of the weakening on the head, so a row covers only the change it was made for.
function stateOf({ config, after }: Judging, { snaps, tables, scripts }: Settling, w: Weakening): string {
  if (w.kind === 'threshold-lowered' && numberFiles(config).includes(w.subject)) return after.blob(w.subject) ?? 'deleted';
  if (w.kind === 'threshold-lowered' && (tables.before.values.has(w.subject) || tables.after.values.has(w.subject))) return `${describeValue(tables.after.values.get(w.subject))} ${tables.after.direction(w.subject) ?? 'no direction'}`;
  if (w.kind === 'promise-changed') {
    const row = snaps.after.invariants.get(w.subject);
    if (w.subject.startsWith('I-')) return row ? row.join('\n') : 'removed';
    const file = w.subject.split(' ')[0]!;
    return after.blob(file) ?? 'deleted';
  }
  const script = /^package\.json#scripts\.(.+)$/.exec(w.subject);
  if (script) return JSON.stringify(scripts?.[script[1]!] ?? null);
  return after.blob(w.subject) ?? 'deleted';
}

// Why a record that fits a weakening by kind and subject still does not clear it: its anchor, and for an owner's record from the base, the change it approves.
function extraWhy(config: Config, approvalOf: Approval, r: Held, w: Weakening): string[] {
  const why = fitsWeakening(r.record, w);
  if (!ownWord(config, w.kind) || r.fromBase !== true) return why;
  const approved = r.record.anchor.split(/\s*;\s*/).map(parseAnchor).find((a) => a?.type === 'approves')?.key;
  const now = approvalOf(r.record.kind, r.record.what);
  if (!approved) return [...why, `it names no change it approves; for this change the anchor holds 'approves ${now}'`];
  if (approved !== now) return [...why, `it approves the change ${approved}, and this change is ${now}: an owner's record covers only the change it was made for`];
  return why;
}

function refused({ config, s, approvalOf }: { config: Config; s: Settling; approvalOf: Approval }, w: Weakening, matching: Held[]): Finding {
  const owners = ownWord(config, w.kind);
  const roles = config.approvers[w.kind] ?? [];
  const place = (r: Held): string => `${r.fromBase === true ? `the base's ${config.weakenings}` : config.weakenings}:${r.record.line}`;
  const why = matching.length === 0 ? [owners ? `no record of it on the base ${s.base.slice(0, 7)}` : 'no record of it in this change'] : matching.flatMap((r) => [...r.why, ...extraWhy(config, approvalOf, r, w)].map((reason) => `the record at ${place(r)}: ${reason}`));
  return {
    ...w,
    cleared: false,
    why,
    needs: `| ${s.today} | ${w.subject.replace(/\|/g, '\\|')} | ${w.kind} | <why the suite may get weaker here> | <anchor>${owners ? `; approves ${approvalOf(w.kind, w.subject)}` : ''} | ${roles.map((r) => (r === 'reviewer' ? 'reviewer <the fresh reviewer agent>' : r)).join(' or ') || '<nobody may approve this kind>'} |`,
    needsBase: owners,
    approves: owners ? approvalOf(w.kind, w.subject) : undefined,
    anchors: anchorHint(w.kind, config),
  };
}

// Each weakening with the record that clears it, or why none does; and each record the change adds, with whether it matched one.
export function settle(ctx: Judging, s: Settling): { findings: Finding[]; records: Array<{ record: Record; matched: boolean; valid: boolean; why: string[] }> } {
  const { config, judgeTree } = ctx;
  for (const w of s.weakenings) if (ownWord(config, w.kind)) w.state ??= stateOf(ctx, s, w);
  const approvalOf = (kind: string, what: string): string => approvalHash(s.weakenings.filter((w) => w.kind === kind && whatMatches(what, w.subject, kind)));
  const context: AnchorContext = { before: s.snaps.before, after: s.snaps.after, diff: ctx.diff, config };
  const added: Held[] = s.added.map((record) => ({
    record,
    matched: false,
    why: ownWord(config, record.kind) ? [`a record of ${record.kind} counts only when it is already on the base ${s.base.slice(0, 7)}: the owner's row lands there first, in a change of its own, and a branch never brings its own`] : validate(record, context),
  }));
  const onBase: Held[] = readWeakenings(judgeTree.read(config.weakenings) ?? '').records
    .filter((record) => ownWord(config, record.kind))
    .map((record) => ({ record, matched: false, why: validate(record, context), fromBase: true }));
  const findings: Finding[] = s.weakenings.map((w) => {
    if (!(RECORD_KINDS as readonly string[]).includes(w.kind)) return { ...w, cleared: false, why: [w.detail] };
    const fits = (r: Held): boolean => r.record.kind === w.kind && whatMatches(r.record.what, w.subject, w.kind);
    const matching = [...onBase.filter(fits), ...added.filter(fits)];
    for (const r of matching) r.matched = true;
    const good = matching.find((r) => r.why.length === 0 && extraWhy(config, approvalOf, r, w).length === 0);
    return good ? { ...w, cleared: true, record: good.record, why: [] } : refused({ config, s, approvalOf }, w, matching);
  });
  const records = added.map((r) => {
    const why = !r.matched && ownWord(config, r.record.kind) ? validate(r.record, context, true) : r.why;
    return { record: r.record, matched: r.matched, valid: why.length === 0, why };
  });
  for (const r of records) {
    if (!r.matched && !r.valid) findings.push({ kind: 'record-invalid', subject: r.record.what, where: `${config.weakenings}:${r.record.line}`, detail: r.why.join('; '), cleared: false, why: r.why });
  }
  return { findings, records };
}
