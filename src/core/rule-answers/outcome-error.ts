import type { MissingImport } from '../../protocol/runner-messages.js';
import { errorItem, Stop } from '../report/errors.js';
import { RULES_RUN_MS } from '../report/limits.js';
import { thenRun } from '../report/next-steps.js';
import { RULES_DIR, RULES_LIB } from '../report/paths.js';
import type { ErrorItem } from '../report/shapes.js';
import type { Crash, RawFinding, RuleFailure } from './shapes.js';
import { present } from '../text/present.js';

export function slowMessage(where: string): string {
  return `had ${where} when the script rules of this run passed the ${RULES_RUN_MS / 1000} seconds they may take together`;
}

// A rule whose load read a package in a node_modules outside the root needs that package installed below the root, not a change of its file.
function crashNext(crash: string, again = 'lawcheck check'): string | undefined {
  const found = /^fails to load: reads .*[\\/]node_modules[\\/]((?:@[^\\/\s]+[\\/])?[^\\/\s]+)/.exec(crash);
  return found === null ? undefined : thenRun(`install ${present(found[1]).replace(/\\/g, '/')} in a node_modules below the root`, again);
}

// The copy of a commit's rules that a run under --law-from loads, and the names its files have in that commit.
export interface CopyOfRules {
  ref: string;
  again: string;
  // The path in the commit of a module of the copy, or null for a module outside it.
  fileAt(url: string): string | null;
  // The text with each path of the copy as the commit has it.
  asInCommit(text: string): string;
  // Set when the rules come from a folder or a file the user gave, whose names stand in place of the paths in .lawcheck/.
  nameOf?: NameOf;
}

export type NameOf = (path: string) => string;

const RULE_PATH = /\.lawcheck\/(?:rules\/[^'"\s:]*[^'"\s:.,]|law\.yaml)/g;

export function namedAs(text: string, nameOf: NameOf): string {
  return text.replace(RULE_PATH, (path) => nameOf(path));
}

// A rule may put its own path into a message, and that path is one of the copy.
export function findingAsGiven(finding: RawFinding, copy?: CopyOfRules): RawFinding {
  if (copy === undefined) return finding;
  const message = copy.asInCommit(finding.message);
  return { ...finding, message: copy.nameOf === undefined ? message : namedAs(message, copy.nameOf) };
}

function outsideGiven(file: string, { again, fileAt, nameOf }: CopyOfRules & { nameOf: NameOf }, missing: MissingImport): ErrorItem | null {
  const target = missing.url === null ? null : fileAt(missing.url);
  const module = missing.parent === null ? null : fileAt(missing.parent);
  // A relative import that leaves the copy leads to a place that the folder the user gave does not have.
  const leaves = target === null ? missing.url !== null && missing.specifier.startsWith('.') : !target.startsWith(RULES_DIR);
  if (module === null || !leaves) return null;
  const from = nameOf(module);
  const message = `fails to load: ${from} imports '${missing.specifier}', which leads outside the rules, and such a rule loads only the files of its rules`;
  return errorItem('rule-crashed', message, { file: nameOf(file), next: thenRun(`import what ${from} needs from a file of lib/ beside it`, again) });
}

function givenCrash(file: string, { crash, missing }: Crash, copy: CopyOfRules & { nameOf: NameOf }): ErrorItem {
  const outside = missing === undefined ? null : outsideGiven(file, copy, missing);
  if (outside !== null) return outside;
  const message = namedAs(copy.asInCommit(crash), copy.nameOf);
  const named = copy.nameOf(file);
  return errorItem('rule-crashed', message, { file: named, next: crashNext(message, copy.again) ?? thenRun(`fix ${named}`, copy.again) });
}

function outsideRules(file: string, { ref, again, fileAt }: CopyOfRules, missing: MissingImport): ErrorItem | null {
  const target = missing.url === null ? null : fileAt(missing.url);
  const module = missing.parent === null ? null : fileAt(missing.parent);
  if (target === null || module === null || target.startsWith(RULES_DIR)) return null;
  const loads = `under --law-from a rule of '${ref}' loads only the files of ${RULES_DIR} of '${ref}'`;
  const message = `fails to load: ${module} of '${ref}' imports '${missing.specifier}', which leads to ${target}, outside ${RULES_DIR}, and ${loads}`;
  const next = thenRun(`on '${ref}', copy what ${module} needs of ${target} into ${RULES_LIB} and import it from there by a relative path`, again);
  return errorItem('rule-crashed', message, { file, next });
}

// Under --law-from a rule loads from a copy of the commit's rules that the run then removes, so a crash names its files as the commit holds them, and its fix belongs to that commit: the work tree's rule may load well.
function crashError(file: string, { crash, missing }: Crash, copy?: CopyOfRules): ErrorItem {
  if (copy === undefined) {
    return errorItem('rule-crashed', crash, { file, next: crashNext(crash) });
  }
  if (copy.nameOf !== undefined) return givenCrash(file, { crash, missing }, { ...copy, nameOf: copy.nameOf });
  const outside = missing === undefined ? null : outsideRules(file, copy, missing);
  if (outside !== null) return outside;
  const message = copy.asInCommit(crash);
  return errorItem('rule-crashed', message, { file, next: crashNext(message, copy.again) ?? thenRun(`fix ${file} on '${copy.ref}'`, copy.again) });
}

// A runner that did not start says nothing about the rule it was to run, so it ends the run as its only error.
export function outcomeError(file: string, outcome: RuleFailure, copy?: CopyOfRules): ErrorItem {
  if ('broken' in outcome) throw new Stop([errorItem('runner-failed', outcome.broken)]);
  if ('slow' in outcome) return errorItem('rules-too-slow', outcome.slow, { file: copy?.nameOf?.(file) ?? file });
  return crashError(file, outcome, copy);
}
