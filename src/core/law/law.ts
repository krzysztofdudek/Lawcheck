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
}

export interface Folders {
  patterns: string[];
  matches: (path: string) => boolean;
}

export interface Law {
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

export function walk(types: TypeDef[], visit: (type: TypeDef, depth: number) => void, depth = 0): void {
  for (const type of types) {
    visit(type, depth);
    walk(type.types, visit, depth + 1);
  }
}
