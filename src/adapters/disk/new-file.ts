import { closeSync, mkdirSync, openSync, writeFileSync, writeSync } from 'node:fs';

export function makeFolder(path: string): void {
  mkdirSync(path, { recursive: true });
}

// Never writes over a file: it answers false where one stands.
export function createFile(path: string, content: string): boolean {
  let fd: number;
  try {
    fd = openSync(path, 'wx');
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

// The code of the failure, or null once the file holds the text.
export function writeOver(path: string, content: string): string | null {
  try {
    writeFileSync(path, content);
    return null;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code ?? 'an error';
  }
}
