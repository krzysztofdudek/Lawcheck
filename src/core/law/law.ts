import { compilePattern } from './glob.js';

export type Status = 'enforced' | 'advisory';

// Whether a rule judges each file of its types, or all files of the repository in one call.
export type Scope = 'files' | 'project';

export interface ContextItem {
  path: string;
  line: number;
}

export interface Rule {
  id: string;
  why: string;
  status: Status;
  scope: Scope;
  scopeLine: number | null;
  line: number;
  context: ContextItem[] | null;
  contextLine: number | null;
  companion: ContextItem | null;
  // The name under `reviewers` of the config that judges this rule; null for the default.
  reviewer: { name: string; line: number } | null;
}

export interface TypeDef {
  id: string;
  about: string | null;
  paths: string[];
  matches: (path: string) => boolean;
  content: RegExp | null;
  expression: string | null;
  rules: string[];
  types: TypeDef[];
  parent: TypeDef | null;
  line: number;
  mayUse: string[] | null;
  waivers: boolean | null;
  language: string | null;
}

export interface Folders {
  patterns: string[];
  matches: (path: string) => boolean;
}

export interface Law {
  version: string;
  // The endings of 'data', in lower case, or null without the key.
  data: string[] | null;
  rules: Map<string, Rule>;
  types: TypeDef[];
  byId: Map<string, TypeDef>;
  required: Folders;
  ignored: Folders;
  signers: Map<string, string> | null;
}

export interface LawProblem {
  line: number;
  message: string;
  tooLarge?: boolean;
}

// A key or value that this Lawcheck does not know, which a newer one may.
export interface Unknown {
  line: number;
  name: string;
}

// Those of the rules that have the scope. A rule tried from a file may have no entry in the law, and then it judges files.
export function rulesOfScope(law: Law, rules: Iterable<string>, scope: Scope): string[] {
  return [...rules].filter((id) => (law.rules.get(id)?.scope ?? 'files') === scope);
}

export function patternFor(folders: Folders, path: string): string | null {
  if (!folders.matches(path)) return null;
  return folders.patterns.find((pattern) => !pattern.startsWith('!') && compilePattern(pattern).test(path)) ?? null;
}

export function takesWaivers(type: TypeDef | null): boolean {
  for (let at = type; at !== null; at = at.parent) if (at.waivers !== null) return at.waivers;
  return true;
}

// The language of the files of a type whose name shows none, with the type that names it: the type itself or the nearest above it.
export function languageOf(type: TypeDef | null): { language: string; from: TypeDef } | null {
  for (let at = type; at !== null; at = at.parent) if (at.language !== null) return { language: at.language, from: at };
  return null;
}

// Whether the name of a file has no ending, such as tools/deploy. A dot that opens the name starts no ending.
export function hasNoEnding(path: string): boolean {
  return !path.slice(path.lastIndexOf('/') + 1).includes('.', 1);
}

export function walk(types: TypeDef[], visit: (type: TypeDef, depth: number) => void, depth = 0): void {
  for (const type of types) {
    visit(type, depth);
    walk(type.types, visit, depth + 1);
  }
}
