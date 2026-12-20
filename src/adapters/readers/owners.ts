import type { TypedFile } from '../../core/law/typing.js';
import { readError } from '../../core/report/errors.js';
import { isBinary } from '../../core/text/lines.js';
import { Unreadable } from './unreadable.js';

export interface Owners {
  bytes: (path: string) => Uint8Array;
  ownerOf: (path: string) => string | undefined;
  typeOf: (path: string) => string | null;
}

export function ownersOf(files: string[], read: (path: string) => Uint8Array, typed: TypedFile[]): Owners {
  const known = new Set(files);
  const typedByPath = new Map(typed.map((file) => [file.path, file.type.id]));
  const bytes = (path: string) => {
    try {
      return read(path);
    } catch (error) {
      throw new Unreadable(path, readError(path, error));
    }
  };
  const ownerOf = (path: string) => {
    const type = typedByPath.get(path);
    if (type !== undefined) return type;
    if (!known.has(path)) return undefined;
    return isBinary(bytes(path)) ? '#binary' : '#untyped';
  };
  return { bytes, ownerOf, typeOf: (path) => typedByPath.get(path) ?? null };
}
