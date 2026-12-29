import { listedFileView } from '@chrisdudek/runes/relations';
import type { Classification, FileView, TargetHint } from '@chrisdudek/runes/relations';
import type { RunNames } from './run-names.js';
import type { Runes } from './runes.js';

export interface Undeclarable {
  root: string;
  files: string[];
  view: FileView;
  ownerOf: (path: string) => string | undefined;
  runes: Runes;
}

const LOCK = 'pnpm-lock.yaml';
const MANIFEST = 'package.json';
const FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const PACKAGE = /^(@[^/]+\/[^/]+|[^./#@][^/:]*)(\/|$)/;

const lastPart = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

function manifestOf(text: string | undefined): object | null {
  if (text === undefined) return null;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null ? value : null;
  } catch {
    // Runes reports a package.json it cannot read; here it only holds no dependency and names no manager.
    return null;
  }
}

function declares(manifest: object, name: string): boolean {
  return Object.entries(manifest).some(([field, deps]: [string, unknown]) => {
    return FIELDS.includes(field) && typeof deps === 'object' && deps !== null && Object.hasOwn(deps, name);
  });
}

function namesPnpm(manifest: object | null): boolean {
  return Object.entries(manifest ?? {}).some(([field, value]: [string, unknown]) => {
    return field === 'packageManager' && typeof value === 'string' && value.startsWith('pnpm@');
  });
}

// Under pnpm, Runes binds a package of the repository only for a project that declares it, so an import that nothing declares reads as one from outside and no may_use list sees it. Such an import is asked again of a view with neither the lockfile nor the field that names pnpm.
export class Undeclared {
  private resolver: ReturnType<Runes['makeResolver']> | null = null;
  private pnpm: boolean | undefined;
  private readonly manifests = new Map<string, object | null>();

  constructor(
    private readonly project: Undeclarable,
    private readonly names: RunNames,
  ) {}

  find(candidates: readonly TargetHint[], from: string, language: string): Classification | null {
    const [hint] = candidates;
    const name = hint?.kind === 'path' ? PACKAGE.exec(hint.specifier)?.[1] : undefined;
    if (name === undefined || !this.usesPnpm() || this.isDeclared(name, from)) return null;
    this.resolver ??= this.newResolver();
    const found = this.resolver.classifyUse(candidates, from, language);
    return found.kind === 'resolved' ? found : null;
  }

  letGo(): void {
    this.resolver = null;
  }

  private usesPnpm(): boolean {
    const { files } = this.project;
    const usedBy = (path: string) => lastPart(path) === LOCK || (lastPart(path) === MANIFEST && namesPnpm(this.manifestAt(path)));
    return (this.pnpm ??= files.some(usedBy));
  }

  private isDeclared(name: string, from: string): boolean {
    const folders = from.split('/').slice(0, -1);
    for (let depth = folders.length; depth >= 0; depth--) {
      const path = [...folders.slice(0, depth), MANIFEST].join('/');
      const manifest = this.manifestAt(path);
      if (manifest !== null && declares(manifest, name)) return true;
    }
    return false;
  }

  private manifestAt(path: string): object | null {
    let manifest = this.manifests.get(path);
    if (manifest === undefined) this.manifests.set(path, (manifest = manifestOf(this.project.view.read(path))));
    return manifest;
  }

  private newResolver(): ReturnType<Runes['makeResolver']> {
    const { root, files, view, ownerOf, runes } = this.project;
    const listed = files.filter((path) => lastPart(path) !== LOCK);
    const unnamed = listedFileView(listed, (path) => {
      const text = view.read(path);
      if (lastPart(path) !== MANIFEST) return text;
      const manifest = manifestOf(text);
      return manifest === null || !namesPnpm(manifest) ? text : JSON.stringify({ ...manifest, packageManager: undefined });
    });
    const resolvePathToFile = runes.makeResolvePathToFile(root, ownerOf, undefined, { files: unnamed });
    return runes.makeResolver({ ownerIndex: { ownerOf }, symbolTable: this.names.symbolTable, resolvePathToFile });
  }
}
