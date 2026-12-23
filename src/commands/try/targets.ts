import type { Law, TypeDef } from '../../core/law/law.js';
import type { TypedFile } from '../../core/law/typing.js';
import { CODES } from '../../core/report/codes.js';
import { usage } from '../../core/report/errors.js';
import { nearPart } from '../../core/text/near.js';
import type { Opened } from '../../steps/opening/open-law.js';
import { isListedFile, isNamedFolder, isPattern, selectTargets } from '../../steps/opening/targets.js';
import type { Typed } from '../../steps/opening/targets.js';
import { bytesOf, typeAll } from '../../steps/opening/work-files.js';
import type { Judged } from '../../steps/running/portion/texts.js';
import type { CommandContext } from '../../steps/running/command.js';
import { givenLawPart } from './options.js';
import type { TryOptions } from './options.js';

export function requireRule(law: Law, id: string): void {
  if (law.rules.has(id)) return;
  if (CODES.has(id)) throw usage(`'${id}' is a code of Lawcheck and no rule of the law; lawcheck check judges it`);
  throw usage(`the law has no rule '${id}'${nearPart(id, [...law.rules.keys()])}`);
}

function requireNamedFiles(named: Typed, { id, words, law }: TryOptions): void {
  if (words.length === 0) throw usage(`a reviewer rule is tried on the files you name, one call each: lawcheck try ${id} <file>...${givenLawPart(law)}`);
  for (const word of words) {
    if (isPattern(word) && !isListedFile(named, word)) throw usage(`a reviewer rule takes files one by one, and '${word}' is a pattern`);
    if (isNamedFolder(named, word)) throw usage(`a reviewer rule takes files one by one, and '${word}' is a directory`);
  }
}

export interface Targets {
  typed: TypedFile[];
  // Null for a rule about the whole project. The rule tried is the one rule of each, whether its type lists the rule or not.
  chosen: Judged<TypeDef | null>[] | null;
}

function ofTypes(typed: TypedFile[], law: Law, ids: string[]): string[] {
  for (const id of ids) if (!law.byId.has(id)) throw usage(`the law has no type '${id}'${nearPart(id, [...law.byId.keys()])}`);
  const below = (file: TypedFile): boolean => {
    for (let type: TypedFile['type'] | null = file.type; type !== null; type = type.parent) if (ids.includes(type.id)) return true;
    return false;
  };
  const paths = typed.filter(below).map((file) => file.path);
  if (paths.length === 0) throw usage(`no file has ${ids.length === 1 ? 'the type' : 'one of the types'} ${ids.join(', ')}`);
  return paths;
}

// A rule about the whole project is tried on every file git lists.
export function wholeProject(opened: Opened, { tools }: CommandContext): Targets {
  return { typed: typeAll(tools, opened).typed, chosen: null };
}

export function targetsOf(opened: Opened, options: TryOptions, kind: 'script' | 'reviewer', { cwd, tools }: CommandContext): Targets {
  const { id, words, types, law } = options;
  const { root, files, listed, read } = opened;
  if (kind === 'reviewer') requireNamedFiles({ tools, root, cwd, files }, options);
  const binary = (path: string) => bytesOf(read.startsBinary, path);
  const named = selectTargets({ tools, root, cwd, files, binary, listed }, words);
  const { typed } = typeAll(tools, opened);
  const typeOf = new Map(typed.map((file) => [file.path, file.type]));
  const listing = () => typed.filter((file) => file.rules.includes(id)).map((file) => file.path);
  const paths = types !== null ? ofTypes(typed, opened.law, types) : words.length > 0 ? named : listing();
  if (types === null && words.length === 0 && paths.length === 0) {
    throw usage(`no file has a type that lists ${id}; name the files to try it on: lawcheck try ${id} <path or pattern>${givenLawPart(law)}`);
  }
  return { typed, chosen: paths.map((path) => ({ path, type: typeOf.get(path) ?? null, rules: [id] })) };
}
