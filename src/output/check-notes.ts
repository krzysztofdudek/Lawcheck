import { lawChangeLine } from '../core/law/difference.js';
import type { Looser } from '../core/law/looser.js';
import type { Raise } from '../core/law/versions.js';
import type { Settled, Uncompared, Why } from '../core/judgement/settle.js';
import { OLD_TEXT_BYTES } from '../core/report/limits.js';
import type { WaiverEntry } from '../core/report/shapes.js';
import { mib, plural } from '../core/text/numbers.js';
import type { Shown } from './safe.js';

const ADDED_SHOWN = 5;

export function addedWaiversLine(waivers: WaiverEntry[], shown: Shown): string | null {
  const added = waivers.filter((w) => w.added === true);
  if (added.length === 0) return null;
  const items = added.slice(0, ADDED_SHOWN).map((w) => `${w.rule} at ${shown(w.file)}:${w.line}`);
  const rest = added.length - ADDED_SHOWN;
  return `note: this change adds ${plural(added.length, 'waiver')}: ${items.join('; ')}${rest > 0 ? `; and ${rest} more` : ''}`;
}

export function judgedByFolderLine(folder: string): string {
  return `note: the law in ${folder} judged this run, not .lawcheck/law.yaml, and nothing was recorded`;
}

export function lawChangedLine(base: string | null): string {
  return `note: the law changed in this change; lawcheck check --full${base === null ? '' : ` --base ${base}`} shows what it finds in the rest of the code`;
}

// from is the commit whose law judged the change, or null when the change was judged by its own law.
export function lawEditedLine(items: string[], from: string | null): string {
  return lawChangeLine(items, from === null ? 'this change edits the law that judges it' : `this change edits its own law, and the law of ${from} judged it`);
}

const FILES_SHOWN = 3;

function filesText(files: string[], shown: Shown): string {
  const rest = files.length - FILES_SHOWN;
  const first = files.slice(0, FILES_SHOWN).map(shown);
  if (rest > 0) return `${first.join(', ')} and ${plural(rest, 'more file')}`;
  return first.length > 1 ? `${first.slice(0, -1).join(', ')} and ${first.at(-1)}` : first.join('');
}

const REASONS: Record<Exclude<Why, 'reads'>, (files: string, rule: string | null) => string> = {
  crashed: (files, rule) => `${rule} crashed on the old text of ${files}`,
  slow: (files, rule) => `${rule} ran out of time on the old text of ${files}`,
  broken: (files, rule) => `${rule} read the old text of ${files}, which does not parse where the new text does`,
  unread: (files, rule) => `${rule === null ? 'Lawcheck' : `the reader for ${rule}`} could not read the old text of ${files}`,
  large: (files) => `the old text of ${files} holds more than ${mib(OLD_TEXT_BYTES)}`,
  converted: (files) => `git keeps the old text of ${files} in another form, by a filter, ident or an encoding in .gitattributes`,
  missing: (files) => `this clone does not hold the old text of ${files}`,
  law: (files) => `Lawcheck cannot read the law of the base, which says whether ${files} had a type`,
  many: (files) => `the old texts hold more findings than one run may, those of ${files} among them`,
};

// One line for each rule and reason, since a finding that blocks as new has to say why it was not compared.
function reasonLines(uncompared: Uncompared[], shown: Shown): string[] {
  const groups = new Map<string, { rule: string | null; why: Exclude<Why, 'reads'>; files: Set<string> }>();
  for (const { rule, file, why } of uncompared) {
    if (why === 'reads') continue;
    const key = `${why} ${rule}`;
    const group = groups.get(key) ?? { rule, why, files: new Set<string>() };
    groups.set(key, group);
    group.files.add(file);
  }
  return [...groups.values()].map(({ rule, why, files }) => {
    const whose = rule === null || why === 'law' ? 'the' : 'its';
    return `note: ${REASONS[why](filesText([...files].sort(), shown), rule)}, so ${whose} findings there count as new`;
  });
}

const RULES_SHOWN = 5;

function firstRules(lines: string[], rest: (count: number) => string): string[] {
  const more = lines.length - RULES_SHOWN;
  return more > 0 ? [...lines.slice(0, RULES_SHOWN), rest(more)] : lines;
}

// The author of the rule has to know which of its modules, or of its packages, reaches the files.
function readingLines(uncompared: Uncompared[], shown: Shown): string[] {
  const rules = new Map(uncompared.filter(({ why }) => why === 'reads').map(({ rule, reads }) => [rule ?? '', reads]));
  const lines = [...rules].sort(([a], [b]) => (a < b ? -1 : 1)).map(([rule, reads]) => {
    const how = reads === undefined ? '' : ` (${reads.by === null ? 'through' : `${shown(reads.by)} uses`} ${shown(reads.what)})`;
    return `note: ${rule} reads files itself${how}, so its findings in the changed files are not compared with the base and count as new`;
  });
  return firstRules(lines, (count) => `note: ${plural(count, 'more rule')} ${count === 1 ? 'reads files itself' : 'read files themselves'}, and what they find counts as new too`);
}

function numberLines(rules: string[]): string[] {
  const lines = rules.map((rule) => {
    return `note: ${rule} finds what the base held but for a number in the message, which counts as new; the rule can give that number as amount, and then a smaller one passes (lawcheck docs script-rules)`;
  });
  return firstRules(lines, (count) => `note: ${plural(count, 'more rule')} can give a number as amount in the same way`);
}

export function settledLines({ uncompared, numbers }: Settled, shown: Shown): string[] {
  return [...readingLines(uncompared, shown), ...reasonLines(uncompared, shown), ...numberLines(numbers)];
}

export function projectNotRunLine(rules: number): string | null {
  if (rules === 0) return null;
  return `note: ${plural(rules, 'rule')} about the whole project did not run; lawcheck check runs ${rules === 1 ? 'it' : 'them'}`;
}

export function olderLine(rules: string[]): string | null {
  if (rules.length === 0) return null;
  const more = rules.length - RULES_SHOWN;
  const named = more > 0 ? `${rules.slice(0, RULES_SHOWN).join(', ')} and ${plural(more, 'more rule')}` : rules.join(', ');
  const [judges, it] = rules.length === 1 ? ['judges', 'it'] : ['judge', 'them'];
  return `note: ${named} ${judges} the whole project, so what breaks ${it} may be older than this change`;
}

export function raiseLine({ to, uses }: Raise, written: string): string {
  const things = uses.map(({ what, since }) => `${what}, new in ${since}`).join(', and ');
  return `note: the law uses ${things}, and says ${written}; raise the number after lawcheck: in .lawcheck/law.yaml to ${to}, so that an older Lawcheck says to update`;
}

function lostLine({ from, files, lacks, more }: Looser, shown: Shown): string {
  const rules = lacks.length === 0 ? [] : [`the ${lacks.length === 1 ? 'rule' : 'rules'} ${lacks.join(', ')}`];
  const lost = [...rules, ...(more === 'any' ? ['the may_use list'] : [])];
  const holds = lost.length === 1 && lacks.length < 2 ? 'holds' : 'hold';
  return `note: no type takes ${filesText(files, shown)} now, which the law of the base gave to ${from}: ${lost.join(' and ')} no longer ${holds} there`;
}

function looserLine(move: Looser, shown: Shown): string {
  const { to, from, files, lacks, more } = move;
  if (to === null) return lostLine(move, shown);
  const rules = lacks.length === 0 ? [] : [`lacks the ${lacks.length === 1 ? 'rule' : 'rules'} ${lacks.join(', ')}`];
  const uses = more === 'any' ? ['may use any file'] : more.length === 0 ? [] : [`may also use ${more.join(', ')}`];
  const taken = `${filesText(files, shown)}, which the law of the base gave to ${from}`;
  return `note: the type ${to} takes ${taken}: it ${[...rules, ...uses].join(' and ')}`;
}

export function looserLines(moves: Looser[] | 'unreadable', shown: Shown): string[] {
  if (moves === 'unreadable') return ['note: Lawcheck cannot read the law of the base, so it cannot say whether this change gives files a looser type'];
  const lines = moves.map((move) => looserLine(move, shown));
  return firstRules(lines, (count) => `note: ${plural(count, 'more type change')} ${count === 1 ? 'gives' : 'give'} files a looser type`);
}
