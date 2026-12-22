import { thenCheck } from '../../core/report/next-steps.js';
import { join } from 'node:path';
import { isReadThroughLink } from '../../adapters/disk/places.js';
import { readWhole } from '../../adapters/disk/read-file.js';
import type { StepRecord } from '../../adapters/machine/step-record.js';
import type { Law } from '../../core/law/law.js';
import { parseLaw } from '../../core/law/parse-law.js';
import { errorItem, lawInvalid, readFailure, Stop } from '../../core/report/errors.js';
import { LAW_BYTES } from '../../core/report/limits.js';
import { LAW } from '../../core/report/paths.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import { decode } from '../../core/text/lines.js';
import { count, mib } from '../../core/text/numbers.js';

function lawTooLarge(line: number, message: string): ErrorItem {
  const next = thenCheck(`make ${LAW} hold less than its limits (1 MiB, 10,000 rules and 1,000 types)`);
  return errorItem('file-too-large', message, { file: LAW, line, next });
}

export function throughLink(file: string): string {
  return `${file} is read through a symbolic link and is not valid; the message of a linked file shows none of its text`;
}

export function lawErrors(record: StepRecord, root: string): { law: Law } | { errors: ErrorItem[] } {
  let source: Uint8Array;
  try {
    source = readWhole(join(root, LAW), LAW);
  } catch (error) {
    return { errors: [lawInvalid(1, `the law cannot be read (${readFailure(error)})`)] };
  }
  if (source.length > LAW_BYTES) {
    return { errors: [lawTooLarge(1, `the law holds ${count(source.length)} bytes, more than the ${mib(LAW_BYTES)} a law may hold`)] };
  }
  record.step('reading the law');
  const { law, problems } = parseLaw(decode(source));
  if (law !== null) return { law };
  if (isReadThroughLink(root, LAW)) return { errors: [lawInvalid(null, throughLink(LAW))] };
  return {
    errors: problems.map(({ line, message, tooLarge }) => (tooLarge ? lawTooLarge(line, message) : lawInvalid(line, message))),
  };
}

export function loadLaw(record: StepRecord, root: string): Law {
  const read = lawErrors(record, root);
  if ('errors' in read) throw new Stop(read.errors);
  return read.law;
}
