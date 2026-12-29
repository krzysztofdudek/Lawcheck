import { listedFileView } from '@chrisdudek/runes/relations';
import type { Classification, FileView, TargetHint } from '@chrisdudek/runes/relations';
import { pnpmMembers } from '../../core/settings/pnpm-workspace.js';
import { isNodeBuiltin } from '../../core/uses/node-builtins.js';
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
const WORKSPACE = 'pnpm-workspace.yaml';
const FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const PACKAGE = /^(@[^/]+\/[^/]+|[^./#@][^/:]*)(\/|$)/;

const lastPart = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
const manifestFolder = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));
const inFolder = (folder: string, name: string): string => (folder === '' ? name : `${folder}/${name}`);

// The folder of a file and each one above it, the nearest first.
function foldersAbove(path: string): string[] {
  const parts = path.split('/').slice(0, -1);
  return parts.map((_, at) => parts.slice(0, parts.length - at).join('/')).concat('');
}

function nameIn(manifest: object | null): string | null {
  const named = Object.entries(manifest ?? {}).find(([field]) => field === 'name');
  return typeof named?.[1] === 'string' ? named[1] : null;
}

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

interface Workspace {
  holds: (folder: string) => boolean;
  // The folders of its members that hold a package.json.
  members: string[];
  // The folder of each member by its name, the first of two with one name.
  named: Map<string, string>;
}

type Resolver = ReturnType<Runes['makeResolver']>;

// Under pnpm, Runes binds a package of the repository only for a project that declares it, so an import that nothing declares reads as one from outside and no may_use list sees it. Such an import is asked again of a view with neither the lockfile nor the field that names pnpm, when it names a member of the pnpm workspace that pnpm would not take from elsewhere.
export class Undeclared {
  private resolver: Resolver | null = null;
  private pnpm: boolean | undefined;
  private readonly manifests = new Map<string, object | null>();
  private readonly workspaces = new Map<string, Workspace>();

  constructor(
    private readonly project: Undeclarable,
    private readonly names: RunNames,
  ) {}

  // first is the resolver that answered outside, asked again from each member that declares the name.
  find(first: Resolver, candidates: readonly TargetHint[], from: string, language: string): Classification | null {
    const [hint] = candidates;
    if (hint?.kind !== 'path' || isNodeBuiltin(hint.specifier)) return null;
    const name = PACKAGE.exec(hint.specifier)?.[1];
    if (name === undefined || !this.usesPnpm()) return null;
    const workspace = this.workspaceOf(from);
    const member = workspace?.named.get(name);
    if (workspace === null || member === undefined) return null;
    if (this.isInstalled(first, workspace, { ...hint, specifier: name }, language)) return null;
    this.resolver ??= this.newResolver();
    const found = this.resolver.classifyUse(candidates, from, language);
    return found.kind === 'resolved' && found.resolvedFile.startsWith(inFolder(member, '')) ? found : null;
  }

  // The workspace of the nearest pnpm-workspace.yaml above the file, or null when there is none or the file's own project is no member of it.
  private workspaceOf(from: string): Workspace | null {
    const { files, view } = this.project;
    const above = foldersAbove(from);
    const root = above.find((folder) => view.isFile(inFolder(folder, WORKSPACE)));
    if (root === undefined) return null;
    let workspace = this.workspaces.get(root);
    if (workspace === undefined) {
      const isMember = pnpmMembers(view.read(inFolder(root, WORKSPACE)) ?? '');
      const under = (folder: string) => root === '' || folder === root || folder.startsWith(`${root}/`);
      const holds = (folder: string) => under(folder) && isMember(folder.slice(root === '' ? 0 : root.length + 1));
      const manifests = files.filter((path) => lastPart(path) === MANIFEST);
      this.workspaces.set(root, (workspace = this.listing(holds, manifests.map(manifestFolder).filter(holds))));
    }
    const own = above.find((folder) => view.isFile(inFolder(folder, MANIFEST))) ?? root;
    return workspace.holds(own) ? workspace : null;
  }

  private listing(holds: Workspace['holds'], members: string[]): Workspace {
    const named = new Map<string, string>();
    for (const folder of members) {
      const name = nameIn(this.manifestAt(inFolder(folder, MANIFEST)));
      if (name !== null && !named.has(name)) named.set(name, folder);
    }
    return { holds, members, named };
  }

  // Whether a member that declares the name gets it from outside the repository: then the name also stands for an installed package.
  private isInstalled(first: Resolver, { members }: Workspace, hint: TargetHint, language: string): boolean {
    const name = hint.kind === 'path' ? hint.specifier : '';
    return members.some((folder) => {
      const manifest = this.manifestAt(inFolder(folder, MANIFEST));
      if (manifest === null || !declares(manifest, name)) return false;
      const found = first.classifyUse([hint], inFolder(folder, MANIFEST), language);
      return found.kind !== 'resolved';
    });
  }

  letGo(): void {
    this.resolver = null;
  }

  private usesPnpm(): boolean {
    const { files } = this.project;
    const usedBy = (path: string) => lastPart(path) === LOCK || (lastPart(path) === MANIFEST && namesPnpm(this.manifestAt(path)));
    return (this.pnpm ??= files.some(usedBy));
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
