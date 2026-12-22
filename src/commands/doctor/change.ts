import { Stop } from '../../core/report/errors.js';
import { touchesLaw } from '../../core/report/paths.js';
import { plural } from '../../core/text/numbers.js';
import { ciBase } from '../../steps/opening/ci.js';
import { theChange } from '../../steps/opening/change.js';
import { workFiles } from '../../steps/opening/work-files.js';
import { failOf, note, ok, stepTo } from './rows.js';
import type { Found, Inputs, Row } from './rows.js';
import { present } from '../../core/text/present.js';

export function baseRow({ tools, base: option, env }: Inputs, found: Found): Row {
  const { git, hide } = tools;
  const root = present(found.root);
  const files = found.files.length > 0 ? found.files : workFiles(tools, root).files;
  // The config stands before origin/HEAD, so without it neither origin/HEAD nor the lack of a base can be named.
  const named = option !== null || Boolean(env.LAWCHECK_BASE) || ciBase(env) !== null;
  if (found.baseSetting === undefined && !named) return { state: 'skip', message: 'needs config', next: null };
  try {
    found.change = theChange(git, { root, files, option, env, setting: found.baseSetting ?? null });
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    return failOf(error.errors, hide);
  }
  const { base, from, changed } = found.change;
  if (base !== null) return ok(`${base}, from ${from}; the change holds ${plural(changed.size, 'file')}`);
  const message = 'no base: no --base, LAWCHECK_BASE, CI variable, base in .lawcheck/config.yaml or origin/HEAD, so a plain check counts every file as changed';
  return note(message, stepTo('pass --base <branch>, or set LAWCHECK_BASE'));
}

export function lawChangeRow({ base }: Inputs, found: Found): Row {
  const change = present(found.change);
  if (change.base === null) return ok('no base, so a plain check judges every file');
  const touched = [...change.changed].filter(touchesLaw).sort();
  if (touched.length === 0) return ok('the change does not touch the law');
  const shown = touched.slice(0, 3).join(', ') + (touched.length > 3 ? `, and ${touched.length - 3} more` : '');
  const next = `lawcheck check --full${base === null ? '' : ` --base ${base}`}  (lists what the law finds in the rest of the code, as debt)`;
  return note(`the change touches the law: ${shown}; a plain check judges only the files that changed`, stepTo(next));
}
