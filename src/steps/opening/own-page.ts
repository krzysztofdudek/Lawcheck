import { docText } from '../../adapters/own-files/package.js';
import { Stop } from '../../core/report/errors.js';

export function ownPage(file: string): string {
  const text = docText(file);
  if (text !== null) return text;
  const message = `${file} is missing from this installation of Lawcheck`;
  throw new Stop([{ code: 'internal', file: null, line: null, message, next: 'reinstall Lawcheck, then run lawcheck check' }]);
}
