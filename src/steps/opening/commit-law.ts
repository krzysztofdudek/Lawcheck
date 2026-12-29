import type { TreeEntry } from '../../core/doors/git.js';
import type { NameOf } from '../../core/rule-answers/outcome-error.js';
import type { Law } from '../../core/law/law.js';
import { parseLaw } from '../../core/law/parse-law.js';
import { problemItems } from './work-law.js';
import { ruleKinds } from '../../core/law/rule-files.js';
import type { Kinds } from '../../core/law/rule-files.js';
import type { Read } from '../../core/law/typing.js';
import { errorItem, Stop } from '../../core/report/errors.js';
import { CONFIG_BYTES, LAW_BYTES } from '../../core/report/limits.js';
import { CONFIG, LAW, RULES_DIR, touchesLaw } from '../../core/report/paths.js';
import { decode } from '../../core/text/lines.js';
import { count, mib } from '../../core/text/numbers.js';
import { loadConfigured } from './configured.js';
import type { Configured } from './configured.js';
import type { RunTools } from './run-tools.js';

export interface LawAt extends Configured {
  ref: string;
  law: Law;
  // The files of the law at the commit, by their path from the root; null is a symbolic link, which Lawcheck reads no rule through.
  files: Map<string, Buffer | null>;
  manifests: Map<string, Buffer>;
  // Set for a law from a folder and a rule from a file, which errors name as the user gave them.
  nameOf?: NameOf;
}

const FILE_MODES = ['100644', '100755'];
const LINK_MODE = '120000';
const MANIFESTS = ['package.json', '.lawcheck/package.json'];

export function saidOf(ref: string): string {
  return `, in the law of '${ref}' that --law-from names`;
}

function unreachableLaw(message: string): Stop {
  const next = `pass --law-from with a commit here that holds ${LAW}, such as the base of the change`;
  return new Stop([errorItem('law-from-unreachable', message, { next })]);
}

export function regularFiles(entries: Map<string, TreeEntry>): string[] {
  return [...entries].filter(([, { type, mode }]) => type === 'blob' && FILE_MODES.includes(mode)).map(([path]) => path);
}

const WITHIN_LIMITS = 'pass --law-from with a commit whose law keeps its limits (1 MiB, 10,000 rules and 1,000 types)';

function lawIn(bytes: Buffer, said: string, running: string): Law {
  if (bytes.length > LAW_BYTES) {
    const message = `the law holds ${count(bytes.length)} bytes, more than the ${mib(LAW_BYTES)} a law may hold${said}`;
    throw new Stop([errorItem('file-too-large', message, { file: LAW, line: 1, next: WITHIN_LIMITS })]);
  }
  const parsed = parseLaw(decode(bytes));
  if (parsed.law !== null) return parsed.law;
  const named = problemItems(parsed, running, { said }).map((item) => (item.code === 'file-too-large' ? { ...item, next: WITHIN_LIMITS } : item));
  throw new Stop(named);
}

// The variables and config.local.yaml are this machine's, not the change's, so they stand over the commit's config.yaml as over the one on disk.
function configIn(tools: RunTools, root: string, bytes: Buffer | null, said: string): Configured {
  if (bytes !== null && bytes.length > CONFIG_BYTES) {
    const message = `the file holds ${count(bytes.length)} bytes, more than the ${mib(CONFIG_BYTES)} the config may hold${said}`;
    throw new Stop([errorItem('file-too-large', message, { file: CONFIG })]);
  }
  return loadConfigured(tools, root, { text: bytes === null ? null : decode(bytes), said });
}

function manifestsAt(tools: RunTools, root: string, commit: string): Map<string, Buffer> {
  const paths = regularFiles(tools.git.treeAt(root, commit, MANIFESTS)).filter((path) => MANIFESTS.includes(path));
  const manifests = new Map<string, Buffer>();
  for (const [path, bytes] of tools.git.blobsAt(root, commit, paths)) if (bytes !== null) manifests.set(path, bytes);
  return manifests;
}

export function lawAt(tools: RunTools, root: string, ref: string): LawAt {
  const { git, record } = tools;
  const commit = git.resolveCommit(root, ref);
  if (commit === null) throw unreachableLaw(`the ref '${ref}' that --law-from names is no commit here`);
  const entries = git.treeAt(root, commit, [LAW, CONFIG, RULES_DIR.slice(0, -1)]);
  const regular = regularFiles(entries);
  if (!regular.includes(LAW)) throw unreachableLaw(`the commit '${ref}' that --law-from names holds no ${LAW}`);
  const blobs = git.blobsAt(root, commit, regular);
  const said = saidOf(ref);
  record.step('reading the law');
  const law = lawIn(blobs.get(LAW) ?? Buffer.alloc(0), said, tools.ownFiles.version());
  const configured = configIn(tools, root, blobs.get(CONFIG) ?? null, said);
  const files = new Map<string, Buffer | null>();
  for (const [path, { mode }] of entries) {
    const bytes = mode === LINK_MODE ? null : blobs.get(path);
    if (bytes !== undefined && (bytes !== null || mode === LINK_MODE)) files.set(path, bytes);
  }
  return { ref, law, ...configured, files, manifests: manifestsAt(tools, root, commit) };
}

// --law-from promises the law as it was committed, so an edit of a rule file in the work tree cannot loosen how the work tree is judged.
export function kindsAt(at: LawAt, workFiles: string[], read: Read): Kinds {
  const ofCommit = [...at.files].filter(([, bytes]) => bytes !== null).map(([path]) => path);
  const files = [...workFiles.filter((path) => !touchesLaw(path)), ...ofCommit].sort();
  const readAt = (path: string): Uint8Array => {
    if (!touchesLaw(path)) return read(path);
    const bytes = at.files.get(path);
    if (bytes == null) throw Object.assign(new Error(`no file ${path} at ${at.ref}`), { code: 'ENOENT' });
    return bytes;
  };
  const kinds = ruleKinds(at.law, files, readAt, (path) => at.files.get(path) === null);
  if (kinds.errors.length > 0) throw new Stop(kinds.errors.map((error) => ({ ...error, message: `${error.message}${saidOf(at.ref)}` })));
  return kinds;
}
