import { comparePaths } from '../text/order.js';
import type { ErrorItem, Finding } from './shapes.js';

export function sortErrors(errors: ErrorItem[]): ErrorItem[] {
  return [...errors].sort(
    (a, b) => comparePaths(a.file ?? '', b.file ?? '') || (a.line ?? 0) - (b.line ?? 0) || comparePaths(a.code, b.code),
  );
}

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((a, b) => comparePaths(a.file, b.file) || (a.line ?? 0) - (b.line ?? 0) || comparePaths(a.code, b.code));
}
