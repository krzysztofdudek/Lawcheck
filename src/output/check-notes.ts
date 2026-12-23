import { lawChangeLine } from '../core/law/difference.js';
import type { Uncompared, Why } from '../core/judgement/settle.js';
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
  many: (files) => `the old texts hold more findings than one run may, those of ${files} among them`,
};

// One line for each rule and reason, since a finding that blocks as new has to say why it was not compared.
export function uncomparedLines(uncompared: Uncompared[], shown: Shown): string[] {
  const reading = [...new Set(uncompared.filter(({ why }) => why === 'reads').map(({ rule }) => rule))].sort();
  const groups = new Map<string, { rule: string | null; why: Exclude<Why, 'reads'>; files: Set<string> }>();
  for (const { rule, file, why } of uncompared) {
    if (why === 'reads') continue;
    const key = `${why} ${rule}`;
    const group = groups.get(key) ?? { rule, why, files: new Set<string>() };
    groups.set(key, group);
    group.files.add(file);
  }
  const lines = [...groups.values()].map(({ rule, why, files }) => {
    return `note: ${REASONS[why](filesText([...files].sort(), shown), rule)}, so ${rule === null ? 'the' : 'its'} findings there count as new`;
  });
  if (reading.length === 0) return lines;
  const [who, its] = reading.length === 1 ? ['reads files itself', 'its'] : ['read files themselves', 'their'];
  return [`note: ${reading.join(', ')} ${who}, so ${its} findings in the changed files are not compared with the base and count as new`, ...lines];
}
