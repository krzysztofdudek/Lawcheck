import { lawChangeLine } from '../core/law/difference.js';
import type { WaiverEntry } from '../core/report/shapes.js';
import { plural } from '../core/text/numbers.js';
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
