import type { OwnFilesDoor } from '../../core/doors/own-files.js';
import { docText, version } from './package.js';

export function ownFilesDoor(): OwnFilesDoor {
  return { docText, version };
}
