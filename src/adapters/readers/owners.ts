import type { Read, TypedFile } from '../../core/law/typing.js';
import { readError } from '../../core/report/errors.js';
import { Unreadable } from './unreadable.js';
import type { Owners } from '../../core/doors/readers.js';

function orUnreadable<T>(look: (path: string) => T): (path: string) => T {
  return (path) => {
    try {
      return look(path);
    } catch (error) {
      throw new Unreadable(path, readError(path, error));
    }
  };
}

export function ownersOf(files: string[], read: Read, typed: TypedFile[]): Owners {
  const known = new Set(files);
  const typedByPath = new Map(typed.map((file) => [file.path, file.type.id]));
  const bytes = Object.assign(orUnreadable(read), { startsBinary: orUnreadable(read.startsBinary) });
  const ownerOf = (path: string) => {
    const type = typedByPath.get(path);
    if (type !== undefined) return type;
    if (!known.has(path)) return undefined;
    return bytes.startsBinary(path) ? '#binary' : '#untyped';
  };
  return { bytes, ownerOf, typeOf: (path) => typedByPath.get(path) ?? null };
}
