import type { TypeDef } from '../core/law/law.js';
import type { Hide } from '../core/review/masking.js';
import type { ListedUse } from '../core/uses/judge-uses.js';
import { mayUseJson, mayUseLine, typeTitle } from './explain-file.js';
import { documentOf, shownWith } from './safe.js';
import type { Shown } from './safe.js';

export interface UsesOfFile {
  path: string;
  type: TypeDef | null;
  chain: TypeDef[];
  // The law leaves the file out, or two types claim it, so check judges no use of it.
  ignored: boolean;
  read: boolean;
  language: string | null;
  uses: ListedUse[];
}

function targetPart({ answer, target, type, candidates }: ListedUse, shown: Shown): string {
  if (answer === 'outside') return '  outside the repository';
  if (answer === 'file') return `  ${type ?? (target === 'binary' ? 'binary' : 'no type')}`;
  if (candidates.length === 0) return '';
  return `  one of ${candidates.map(({ file, type: of }) => `${shown(file)} (${of ?? 'no type'})`).join(', ')}`;
}

function useLine(use: ListedUse, shown: Shown): string {
  const verdict = use.verdict === 'unresolved' && use.reason !== null ? `unresolved: ${use.reason}` : use.verdict;
  return `    ${use.line}  ${shown(use.what)}${targetPart(use, shown)}  ${verdict}`;
}

export function listedText({ path, type, chain, ignored, read, language, uses }: UsesOfFile, hide: Hide): string {
  const shown = shownWith(hide);
  const lines = [shown(path)];
  if (type === null) lines.push(`  type:  none, so may_use restricts none of its uses${ignored ? ' (lawcheck explain says why)' : ''}`);
  else lines.push(`  type:  ${typeTitle(type, chain, shown)}`, mayUseLine(type));
  if (!read) lines.push('  uses:  not read: Lawcheck has no reader for this file');
  else if (uses.length === 0) lines.push(`  uses:  none${language === null ? ': the file has no script block' : ''}`);
  else lines.push('  uses:', ...uses.map((use) => useLine(use, shown)));
  return lines.join('\n') + '\n';
}

function listedDocument({ line, answer, what, file, type, verdict, reason, candidates }: ListedUse): object {
  return { line, answer, what, file, type, verdict, reason, candidates };
}

export function listedJson({ path, type, read, language, uses }: UsesOfFile): string {
  return documentOf({
    schema: 'lawcheck-explain/0',
    subject: 'uses',
    path,
    type: type?.id ?? null,
    may_use: mayUseJson(type),
    read,
    language,
    uses: uses.map(listedDocument),
  });
}
