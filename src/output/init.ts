import { LAW } from '../core/report/paths.js';
import { documentOf } from './safe.js';

export interface Started {
  // The folder of the law below the top of the work tree, empty at the top.
  prefix: string;
  created: string[];
  kept: string[];
  // Whether git ignores the law.
  ignored: boolean;
}

const NEXT = 'describe your first file type in .lawcheck/law.yaml  (lawcheck docs first-law shows how)';

export function initJson({ prefix, created, kept, ignored }: Started): string {
  const text = ignored ? `git ignores ${LAW}, so remove the line that ignores it, which git check-ignore -v ${LAW} shows, then ${NEXT}` : NEXT;
  return documentOf({ schema: 'lawcheck-init/0', root: prefix, created, kept, next: { command: null, text } });
}

export function initText({ prefix, created, kept, ignored }: Started): string {
  const lines = [`lawcheck: created ${created.join(' and ')}${kept.length === 0 ? '' : `; kept ${kept.join(' and ')}`}`];
  if (prefix !== '') lines.push(`note: the law covers only the files below ${prefix}`);
  if (ignored) lines.push(`note: git ignores ${LAW}, so no commit carries the law and no other checkout has it; remove the line that ignores it, as \`git check-ignore -v ${LAW}\` shows`);
  lines.push('', 'Nothing is checked yet: the law has no types.', 'Nothing runs lawcheck check by itself yet: once the law has types, run lawcheck guard.', `next: ${NEXT}`);
  return lines.join('\n') + '\n';
}
