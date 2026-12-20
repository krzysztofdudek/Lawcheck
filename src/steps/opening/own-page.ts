import { docText } from '../../adapters/own-files/package.js';
import { errorItem, Stop } from '../../core/report/errors.js';
import { thenCheck } from '../../core/report/next-steps.js';

export function ownPage(file: string): string {
  const text = docText(file);
  if (text !== null) return text;
  const message = `${file} is missing from this installation of Lawcheck`;
  throw new Stop([errorItem('internal', message, { next: thenCheck('reinstall Lawcheck') })]);
}
