import { basename, dirname, join, resolve } from 'node:path';
import { ID } from '../../core/law/keys.js';
import type { Kinds } from '../../core/law/rule-files.js';
import { CODES } from '../../core/report/codes.js';
import { errorItem, fileUnreadable, readError, Stop, usage } from '../../core/report/errors.js';
import { RULES_DIR, RULES_LIB } from '../../core/report/paths.js';
import type { NameOf } from '../../core/rule-answers/outcome-error.js';
import type { LawAt } from './commit-law.js';
import { filesInForm, manifestsNow, namesIn } from './folder-law.js';
import type { RunTools } from './run-tools.js';

// The script rule --rule-file names, as the user gave it, and the id it has by the name of its file.
export interface FileRule {
  given: string;
  id: string;
}

export function fileRule(given: string): FileRule {
  const name = basename(given);
  if (!name.endsWith('.mjs')) {
    throw usage('--rule-file takes a script rule (.mjs); a reviewer rule needs its why from a law, so try it with --law <folder>');
  }
  const id = name.slice(0, -'.mjs'.length);
  if (!ID.test(id)) throw usage(`the id of a rule is the name of its file, and '${id}' is not kebab-case`);
  if (CODES.has(id)) throw usage(`'${id}' is a code of Lawcheck and can be the id of no rule; rename the file`);
  return { given, id };
}

function pathOf(id: string): string {
  return `${RULES_DIR}${id}.mjs`;
}

export function namesOfRule({ given, id }: FileRule, law: string | null): NameOf {
  const inLaw: NameOf = law === null ? (path) => path : namesIn(law);
  return (path) => (path === pathOf(id) ? given : inLaw(path));
}

// No rule is read through a symbolic link, as one in force is not.
function bytesOfRule({ disk }: RunTools, cwd: string, { given }: FileRule): Buffer {
  const full = resolve(disk.realPath(resolve(cwd)), given);
  if (!disk.mayBeThere(full)) throw new Stop([fileUnreadable(given, 'ENOENT')]);
  if (disk.isLink(dirname(full), basename(full))) {
    throw new Stop([errorItem('usage', `--rule-file names ${given}, a symbolic link, and Lawcheck reads no rule through one`)]);
  }
  try {
    return Buffer.from(disk.readWhole(full, given));
  } catch (error) {
    throw new Stop([readError(given, error)]);
  }
}

function libInForce({ disk }: RunTools, root: string): Map<string, Buffer | null> {
  if (disk.isLink(root, '.lawcheck')) return new Map();
  return filesInForm(disk.folderFiles(join(root, '.lawcheck'), 'rules'), (path) => path);
}

export type RuleBase = Omit<LawAt, 'ref' | 'files' | 'manifests' | 'nameOf'> & { files?: LawAt['files'] };

export interface Place {
  root: string;
  cwd: string;
}

// The rule loads as if it lay in .lawcheck/rules/ beside the lib/ of the law that judges, and no other rule is looked at.
export function lawWithRule(tools: RunTools, place: Place, base: RuleBase, rule: FileRule & { law: string | null }): LawAt {
  const { root, cwd } = place;
  const bytes = bytesOfRule(tools, cwd, rule);
  const all = base.files ?? libInForce(tools, root);
  const files = new Map([...all].filter(([path]) => path.startsWith(RULES_LIB)));
  files.set(pathOf(rule.id), bytes);
  return { ...base, ref: rule.given, files, manifests: manifestsNow(tools, root), nameOf: namesOfRule(rule, rule.law) };
}

export function kindsOfRule({ id }: FileRule): Kinds {
  return { errors: [], unreadable: [], scripts: new Set([id]), reviewers: new Map() };
}
