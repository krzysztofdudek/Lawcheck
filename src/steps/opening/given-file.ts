import { resolve } from 'node:path';
import type { DiskDoor } from '../../core/doors/disk.js';

export function writeGiven(disk: DiskDoor, cwd: string, path: string, text: string): string | null {
  return disk.writeOver(resolve(cwd, path), text);
}
