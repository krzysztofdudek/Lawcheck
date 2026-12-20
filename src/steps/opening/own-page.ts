import type { OwnFilesDoor } from '../../core/doors/own-files.js';
import { Stop } from '../../core/report/errors.js';

export function ownPage(ownFiles: OwnFilesDoor, file: string): string {
  const text = ownFiles.docText(file);
  if (text !== null) return text;
  const message = `${file} is missing from this installation of Lawcheck`;
  throw new Stop([{ code: 'internal', file: null, line: null, message, next: 'reinstall Lawcheck, then run lawcheck check' }]);
}
