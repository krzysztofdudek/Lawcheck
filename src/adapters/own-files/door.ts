import type { OwnFilesDoor } from '../../core/doors/own-files.js';
import { docText } from './package.js';

export function ownFilesDoor(): OwnFilesDoor {
  return { docText };
}
