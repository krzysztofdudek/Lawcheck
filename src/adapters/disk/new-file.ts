import { closeSync, mkdirSync, openSync, writeFileSync, writeSync } from 'node:fs';

export function makeFolder(path: string): void {
  mkdirSync(path, { recursive: true });
}

export function createFile(path: string, content: string, executable = false): boolean {
  let fd: number;
  try {
    fd = openSync(path, 'wx', executable ? 0o777 : 0o666);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  }
  try {
    writeSync(fd, content);
  } finally {
    closeSync(fd);
  }
  return true;
}

export function writeOver(path: string, content: string): string | null {
  try {
    writeFileSync(path, content);
    return null;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code ?? 'the system gave no error code';
  }
}
