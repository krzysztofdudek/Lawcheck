import { listedFileView } from '@chrisdudek/runes/relations';
import type { FileView } from '@chrisdudek/runes/relations';
import { catalogSpec } from '../../core/settings/pnpm-workspace.js';
import type { RunNames } from './run-names.js';
import type { Runes } from './runes.js';

export const FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const ENTRY = 'lawcheck-entry.js';

export interface Declared {
  name: string;
  // The folder of the member of that name, and the folders of the members that declare it.
  member: string;
  declaring: string[];
  // The text of the pnpm-workspace.yaml, for its catalogs.
  workspace: string;
}

interface Asked {
  root: string;
  files: string[];
  view: FileView;
  ownerOf: (path: string) => string | undefined;
  runes: Runes;
  manifestAt: (path: string) => object | null;
}

export const inFolder = (folder: string, name: string): string => (folder === '' ? name : `${folder}/${name}`);

function withCatalogs(manifest: object, workspace: string): object {
  const out = Object.entries(manifest).map(([field, deps]: [string, unknown]) => {
    if (!FIELDS.includes(field) || typeof deps !== 'object' || deps === null) return [field, deps];
    const spelled = (name: string, spec: unknown) => (typeof spec === 'string' ? catalogSpec(workspace, spec, name) : spec);
    const written = Object.entries(deps).map(([name, spec]: [string, unknown]) => [name, spelled(name, spec)]);
    return [field, Object.fromEntries(written)];
  });
  return Object.fromEntries(out);
}

// Whether a member that declares the name takes it from somewhere other than the member of that name: from the registry, or from another folder. The name then stands for that package too. Runes is asked what each declaration links, in a view where the member offers an entry of its own, so the answer does not turn on what the member really offers.
export function isInstalled(asked: Asked, { name, member, declaring, workspace }: Declared, names: RunNames): boolean {
  if (declaring.length === 0) return false;
  const { root, files, view, ownerOf, runes, manifestAt } = asked;
  const entry = inFolder(member, ENTRY);
  const own = inFolder(member, 'package.json');
  const probed = listedFileView([...files, entry], (path) => {
    if (path === entry) return '';
    const manifest = path.endsWith('package.json') ? manifestAt(path) : null;
    if (manifest === null) return view.read(path);
    return JSON.stringify(path === own ? { ...manifest, exports: `./${ENTRY}` } : withCatalogs(manifest, workspace));
  });
  const owners = (path: string) => (path === entry ? ENTRY : ownerOf(path));
  const resolvePathToFile = runes.makeResolvePathToFile(root, owners, undefined, { files: probed });
  const resolver = runes.makeResolver({ ownerIndex: { ownerOf: owners }, symbolTable: names.symbolTable, resolvePathToFile });
  return declaring.some((folder) => {
    const found = resolver.classifyUse([{ kind: 'path', specifier: name }], inFolder(folder, 'package.json'), 'typescript');
    return found.kind !== 'resolved' || found.resolvedFile !== entry;
  });
}
