import { join } from 'node:path';
import { createFile, makeFolder } from '../../adapters/disk/new-file.js';
import { isLink, standingAt } from '../../adapters/disk/places.js';
import type { Git } from '../../adapters/git/git.js';
import { ignoresPath } from '../../adapters/git/questions.js';
import { Stop } from '../../core/report/errors.js';
import { LAW } from '../../core/report/paths.js';

const FOLDER = '.lawcheck';
const AGAIN = 'and to run lawcheck init again';

function inTheWay(place: string, message: string): Stop {
  return new Stop([{ code: 'file-unwritable', file: place, line: null, message, next: `ask the user to move ${place} out of the way ${AGAIN}` }]);
}

function unwritablePlace(place: string, error: unknown): Stop {
  const code = (error as NodeJS.ErrnoException).code ?? 'an error';
  return new Stop([{ code: 'file-unwritable', file: place, line: null, message: `cannot be written (${code})`, next: `ask the user to make ${place} writable ${AGAIN}` }]);
}

function folderObstacle(path: string): string | null {
  const standing = standingAt(path);
  if (standing === null || standing.leadsTo === 'folder') return null;
  if (standing.leadsTo === null) return 'it is a symbolic link to a place that does not exist, so the folder .lawcheck cannot be made';
  return standing.link ? 'it is a symbolic link to a file, so the folder .lawcheck cannot be made' : 'it is a file, so the folder .lawcheck cannot be made';
}

function fileObstacle(path: string, place: string): string | null {
  const standing = standingAt(path);
  if (standing === null || standing.leadsTo === 'file') return null;
  if (standing.leadsTo === null) return `it is a symbolic link to a place that does not exist, so the file ${place} cannot be written`;
  return `it is ${standing.leadsTo === 'folder' ? 'a folder' : 'no regular file'}, so the file ${place} cannot be written`;
}

export function requireRoom(dir: string, file: string): void {
  const folder = folderObstacle(join(dir, FOLDER));
  if (folder !== null) throw inTheWay(FOLDER, folder);
  const blocked = fileObstacle(join(dir, file), file);
  if (blocked !== null) throw inTheWay(file, blocked);
}

export function makeLawFolder(dir: string): void {
  try {
    makeFolder(join(dir, FOLDER));
  } catch (error) {
    throw unwritablePlace(FOLDER, error);
  }
}

// Answers false where a file stands already, and leaves that file as it is.
export function writeNew(path: string, content: string, place = path): boolean {
  try {
    return createFile(path, content);
  } catch (error) {
    throw unwritablePlace(place, error);
  }
}

// git check-ignore refuses a path beyond a symbolic link, and .lawcheck can be a link to a folder.
export function ignoresNewLaw(git: Git, dir: string): boolean {
  return !isLink(dir, FOLDER) && ignoresPath(git, dir, LAW);
}
