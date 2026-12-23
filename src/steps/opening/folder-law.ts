import { join, resolve } from 'node:path';
import type { FolderFile } from '../../core/doors/disk.js';
import type { Law } from '../../core/law/law.js';
import { parseLaw } from '../../core/law/parse-law.js';
import { ruleKinds } from '../../core/law/rule-files.js';
import type { Kinds } from '../../core/law/rule-files.js';
import type { Read } from '../../core/law/typing.js';
import { entryOf } from '../../core/report/codes.js';
import { thenCheck, thenRun } from '../../core/report/next-steps.js';
import { lawInvalid, readError, Stop, usage } from '../../core/report/errors.js';
import { FILE_TEXT_BYTES, LAW_BYTES } from '../../core/report/limits.js';
import { LAW, RULES_DIR } from '../../core/report/paths.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import { namedAs } from '../../core/rule-answers/outcome-error.js';
import type { NameOf } from '../../core/rule-answers/outcome-error.js';
import { decode } from '../../core/text/lines.js';
import { count, mib } from '../../core/text/numbers.js';
import type { LawAt } from './commit-law.js';
import { loadConfigured } from './configured.js';
import type { RunTools } from './run-tools.js';
import { lawTooLarge, throughLink } from './work-law.js';

const MANIFESTS = ['package.json', '.lawcheck/package.json'];

function replaced(path: string): boolean {
  return path === LAW || path.startsWith(RULES_DIR);
}

// A path of the law in .lawcheck/ by the name the file has in the folder the user gave.
export function namesIn(folder: string): NameOf {
  const top = folder.replace(/(?<=.)[\\/]+$/, '');
  return (path) => (replaced(path) ? `${top}/${path.slice('.lawcheck/'.length)}` : path);
}

export function asNamed(errors: ErrorItem[], nameOf: NameOf): ErrorItem[] {
  return errors.map((error) => {
    const { file, message, next } = error;
    return {
      ...error,
      file: file === null ? null : nameOf(file),
      message: namedAs(message, nameOf),
      ...(next === undefined ? {} : { next: namedAs(next, nameOf) }),
    };
  });
}

const OWN_PATH = /(?<![\w./\\-])\.lawcheck\/(?:law\.yaml|rules\/lib\/)/g;

// A next step names the law and its lib/ by their places in .lawcheck/. One that follows another folder is a file of that folder, or has its given name already.
export function stepAsNamed(step: string, nameOf: NameOf): string {
  return step.replace(OWN_PATH, (path) => nameOf(path));
}

// Ends each next step of a run that judges by what the user gave with the command that runs it again, and names the law that judged.
export function nextAsGiven(errors: ErrorItem[], nameOf: NameOf, again: string): ErrorItem[] {
  return errors.map((error) => {
    // An error about all findings of a rule names the rule by its place in .lawcheck/, whichever law judged.
    const file = error.code === 'too-many-findings' && error.file?.startsWith(RULES_DIR) ? nameOf(error.file) : error.file;
    const own = error.next ?? entryOf(error.code).next({ file: error.file, line: error.line, message: error.message, command: 'check' });
    const next = stepAsNamed(own, nameOf).replace(/, then run lawcheck (?:check|try again)(?=;|$)/, () => thenRun('', again));
    return next === own && file === error.file ? error : { ...error, file, next };
  });
}

export function manifestsNow(tools: RunTools, root: string): Map<string, Buffer> {
  const manifests = new Map<string, Buffer>();
  for (const path of MANIFESTS) {
    const bytes = tools.disk.fileNow(join(root, path));
    if (bytes !== null) manifests.set(path, bytes);
  }
  return manifests;
}

function unreadRule(file: string, error: unknown): ErrorItem {
  const item = readError(file, error);
  return item.code === 'file-too-large' ? { ...item, file, next: thenCheck(`make ${file} smaller than ${mib(FILE_TEXT_BYTES)}`) } : item;
}

// The files below a folder shaped as .lawcheck is, by the paths they will have once in force; null is a symbolic link.
export function filesInForm(found: FolderFile[], nameOf: NameOf): Map<string, Buffer | null> {
  const files = new Map<string, Buffer | null>();
  const unreadable: ErrorItem[] = [];
  for (const { path, bytes, error } of found) {
    if (error !== undefined) unreadable.push(unreadRule(nameOf(`.lawcheck/${path}`), error));
    else files.set(`.lawcheck/${path}`, bytes);
  }
  if (unreadable.length > 0) throw new Stop(unreadable);
  return files;
}

function lawOf(bytes: Buffer, linked: boolean, nameOf: NameOf): Law {
  const file = nameOf(LAW);
  if (bytes.length > LAW_BYTES) {
    const message = `the law holds ${count(bytes.length)} bytes, more than the ${mib(LAW_BYTES)} a law may hold`;
    throw new Stop([lawTooLarge(1, message, file)]);
  }
  const { law, problems } = parseLaw(decode(bytes));
  if (law !== null) return law;
  if (linked) throw new Stop(asNamed([lawInvalid(null, throughLink(file))], nameOf));
  const items = problems.map(({ line, message, tooLarge }) => {
    return tooLarge ? lawTooLarge(line, message, file) : lawInvalid(line, message);
  });
  throw new Stop(asNamed(items, nameOf));
}

export function lawFromFolder(tools: RunTools, root: string, cwd: string, folder: string): LawAt {
  const { disk, record } = tools;
  const full = resolve(disk.realPath(resolve(cwd)), folder);
  const nameOf = namesIn(folder);
  const path = join(full, 'law.yaml');
  if (!disk.mayBeThere(path)) throw usage(`--law names ${folder}, which holds no law.yaml; give a folder shaped as .lawcheck is`);
  record.step('reading the law');
  let bytes: Buffer;
  try {
    bytes = Buffer.from(disk.readWhole(path, nameOf(LAW)));
  } catch (error) {
    throw new Stop([readError(nameOf(LAW), error)]);
  }
  const law = lawOf(bytes, disk.isLink(full, 'law.yaml'), nameOf);
  const files = filesInForm(disk.folderFiles(full, 'rules'), nameOf);
  files.set(LAW, bytes);
  return { ref: folder, law, ...loadConfigured(tools, root), files, manifests: manifestsNow(tools, root), nameOf };
}

// The rules of the folder stand in place of those in .lawcheck/, and every other file is the work tree's.
export function kindsInFolder(at: LawAt, nameOf: NameOf, workFiles: string[], read: Read): Kinds {
  const given = [...at.files].filter(([, bytes]) => bytes !== null).map(([path]) => path);
  const files = [...workFiles.filter((path) => !replaced(path)), ...given].sort();
  const readAt = (path: string): Uint8Array => {
    if (!replaced(path)) return read(path);
    const bytes = at.files.get(path);
    if (bytes == null) throw Object.assign(new Error(`no file ${path}`), { code: 'ENOENT' });
    return bytes;
  };
  const kinds = ruleKinds(at.law, files, readAt, (path) => at.files.get(path) === null);
  if (kinds.errors.length > 0) throw new Stop(asNamed(kinds.errors, nameOf));
  return { ...kinds, unreadable: asNamed(kinds.unreadable, nameOf) };
}
