import type { OwnFilesDoor } from '../../core/doors/own-files.js';
import { errorItem, Stop } from '../../core/report/errors.js';
import { thenCheck } from '../../core/report/next-steps.js';

export function ownPage(ownFiles: OwnFilesDoor, file: string): string {
  const text = ownFiles.docText(file);
  if (text !== null) return text;
  const message = `${file} is missing from this installation of Lawcheck`;
  throw new Stop([errorItem('internal', message, { next: thenCheck('reinstall Lawcheck') })]);
}
