import { join } from 'node:path';
import type { Law } from '../../core/law/law.js';
import { parseLaw } from '../../core/law/parse-law.js';
import { Stop, readFailure } from '../../core/report/errors.js';
import { LAW_BYTES } from '../../core/report/limits.js';
import { LAW } from '../../core/report/paths.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import { decode } from '../../core/text/lines.js';
import { count, mib } from '../../core/text/numbers.js';
import type { RunTools } from './run-tools.js';

function lawTooLarge(line: number, message: string): ErrorItem {
  const next = `make ${LAW} hold less than its limits (1 MiB, 10,000 rules and 1,000 types), then run lawcheck check`;
  return { code: 'file-too-large', file: LAW, line, message, next };
}

export function throughLink(file: string): string {
  return `${file} is read through a symbolic link and is not valid; the message of a linked file shows none of its text`;
}

export function lawErrors({ disk, record }: Pick<RunTools, 'disk' | 'record'>, root: string): { law: Law } | { errors: ErrorItem[] } {
  let source: Uint8Array;
  try {
    source = disk.readWhole(join(root, LAW), LAW);
  } catch (error) {
    return { errors: [{ code: 'law-invalid', file: LAW, line: 1, message: `the law cannot be read (${readFailure(error)})` }] };
  }
  if (source.length > LAW_BYTES) {
    return { errors: [lawTooLarge(1, `the law holds ${count(source.length)} bytes, more than the ${mib(LAW_BYTES)} a law may hold`)] };
  }
  record.step('reading the law');
  const { law, problems } = parseLaw(decode(source));
  if (law !== null) return { law };
  if (disk.isReadThroughLink(root, LAW)) return { errors: [{ code: 'law-invalid', file: LAW, line: null, message: throughLink(LAW) }] };
  return {
    errors: problems.map(({ line, message, tooLarge }) => (tooLarge ? lawTooLarge(line, message) : { code: 'law-invalid', file: LAW, line, message })),
  };
}

export function loadLaw(tools: Pick<RunTools, 'disk' | 'record'>, root: string): Law {
  const read = lawErrors(tools, root);
  if ('errors' in read) throw new Stop(read.errors);
  return read.law;
}
