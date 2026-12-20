import { resolve } from 'node:path';
import { writeOver } from '../../adapters/disk/new-file.js';

export function writeGiven(cwd: string, path: string, text: string): string | null {
  return writeOver(resolve(cwd, path), text);
}
