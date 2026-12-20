import { resolve } from 'node:path';
import { writeOver } from '../../adapters/disk/new-file.js';

// Writes a file the user named from the current folder: the code of the failure, or null once it is written.
export function writeGiven(cwd: string, path: string, text: string): string | null {
  return writeOver(resolve(cwd, path), text);
}
