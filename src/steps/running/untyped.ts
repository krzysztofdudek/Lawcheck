import { patternFor } from '../../core/law/law.js';
import type { Law } from '../../core/law/law.js';

export function untypedFindings(law: Law, paths: string[]): { file: string; message: string }[] {
  return paths.map((file) => ({ file, message: `the file lies under required (${patternFor(law.required, file)}) and no type of the law takes it` }));
}
