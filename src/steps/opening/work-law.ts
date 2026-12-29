import { thenCheck } from '../../core/report/next-steps.js';
import { join } from 'node:path';
import type { Law } from '../../core/law/law.js';
import { parseLaw } from '../../core/law/parse-law.js';
import type { ParsedLaw } from '../../core/law/parse-law.js';
import { newerThings } from '../../core/law/versions.js';
import { errorItem, lawInvalid, lawNewer, readFailure, Stop } from '../../core/report/errors.js';
import { LAW_BYTES } from '../../core/report/limits.js';
import { LAW } from '../../core/report/paths.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import { decode } from '../../core/text/lines.js';
import { count, mib } from '../../core/text/numbers.js';
import type { RunTools } from './run-tools.js';

export function lawTooLarge(line: number, message: string, file = LAW): ErrorItem {
  const next = thenCheck(`make ${file} hold less than its limits (1 MiB, 10,000 rules and 1,000 types)`);
  return errorItem('file-too-large', message, { file, line, next });
}

export function throughLink(file: string): string {
  return `${file} is read through a symbolic link and is not valid; the message of a linked file shows none of its text`;
}

// What stands against a law that does not parse. said names the law where it is not the one of the work tree.
interface Named {
  file?: string;
  said?: string;
}

export function problemItems(parsed: ParsedLaw, running: string, { file = LAW, said = '' }: Named = {}): ErrorItem[] {
  const { problems, version, unknowns } = parsed;
  const newer = newerThings(unknowns, version, running);
  if (version !== null && newer.length > 0) {
    const versions = { written: version, running, said };
    return newer.map(({ line, name }) => lawNewer(line, name, versions));
  }
  return problems.map(({ line, message, tooLarge }) => {
    const full = `${message}${said}`;
    return tooLarge ? lawTooLarge(line, full, file) : lawInvalid(line, full);
  });
}

export function lawErrors({ disk, record, ownFiles }: Pick<RunTools, 'disk' | 'record' | 'ownFiles'>, root: string): { law: Law } | { errors: ErrorItem[] } {
  let source: Uint8Array;
  try {
    source = disk.readWhole(join(root, LAW), LAW);
  } catch (error) {
    return { errors: [lawInvalid(1, `the law cannot be read (${readFailure(error)})`)] };
  }
  if (source.length > LAW_BYTES) {
    return { errors: [lawTooLarge(1, `the law holds ${count(source.length)} bytes, more than the ${mib(LAW_BYTES)} a law may hold`)] };
  }
  record.step('reading the law');
  const parsed = parseLaw(decode(source));
  if (parsed.law !== null) return { law: parsed.law };
  if (disk.isReadThroughLink(root, LAW)) return { errors: [lawInvalid(null, throughLink(LAW))] };
  return { errors: problemItems(parsed, ownFiles.version()) };
}

export function loadLaw(tools: Pick<RunTools, 'disk' | 'record' | 'ownFiles'>, root: string): Law {
  const read = lawErrors(tools, root);
  if ('errors' in read) throw new Stop(read.errors);
  return read.law;
}
