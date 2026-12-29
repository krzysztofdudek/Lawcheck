import type { Law } from '../../core/law/law.js';
import { kindsAt, lawAt, saidOf } from './commit-law.js';
import type { LawAt } from './commit-law.js';
import { localConfigOfChange, packagesOfChange } from './commit-rules.js';
import { Stop } from '../../core/report/errors.js';
import { loadConfigured, reviewerNameErrors } from './configured.js';
import type { Configured } from './configured.js';
import { findRoot, locate, realFolder, requireGit } from './root.js';
import type { RunTools } from './run-tools.js';
import { loadRuleFiles, workFiles } from './work-files.js';
import type { RuleFiles } from './work-files.js';
import { loadLaw } from './work-law.js';
import { asNamed, kindsInFolder, lawFromFolder } from './folder-law.js';
import { kindsOfRule, lawWithRule } from './file-rule.js';
import type { FileRule } from './file-rule.js';

export interface LawAsked {
  cwd: string;
  // The commit --law-from names, whose law judges in place of the one in the work tree.
  lawFrom?: string | null;
  // The folder --law names, shaped as .lawcheck is, whose law judges in place of the one in the work tree.
  lawFolder?: string | null;
  // The rule --rule-file names, which is tried beside the lib/ of the law that judges and needs no entry in it.
  ruleFile?: FileRule | null;
  // Whether a context file that cannot be read ends the run here; a run that types the files reports it with theirs.
  withContext?: boolean;
  // Judges the words of the user that name a part of the law, before the settings and the rule files are read.
  named?: (law: Law) => void;
}

export interface Opened extends RuleFiles, Configured {
  root: string;
  law: Law;
  at: LawAt | null;
  // False for a run that judges by what the user gave, which records nothing.
  cacheWrites?: boolean;
}

export function openRoot(tools: RunTools, cwd: string): string {
  const root = locate(tools, cwd);
  requireGit(tools.git, root);
  return root;
}

function ofCommit(tools: RunTools, root: string, ref: string): Opened {
  const at = lawAt(tools, root, ref);
  const work = workFiles(tools, root);
  localConfigOfChange(tools, root, work.listed);
  packagesOfChange(work.listed, ref);
  const { config, from, named, baseSetting, memory } = at;
  const kinds = kindsAt(at, work.files, work.read);
  return { root, at, law: at.law, config, from, named, baseSetting, memory, ...work, kinds };
}

// A law from a folder needs none in the repository, and then the current folder is the root, as for init.
function ofFolder(tools: RunTools, cwd: string, folder: string, judge: LawAsked['named']): Opened {
  const root = findRoot(tools.disk, cwd) ?? realFolder(tools.disk, cwd);
  requireGit(tools.git, root);
  const at = lawFromFolder(tools, root, cwd, folder);
  judge?.(at.law);
  const work = { ...workFiles(tools, root), named: at.named };
  const { law, config, from, baseSetting, memory, nameOf = (path) => path } = at;
  const kinds = kindsInFolder(at, nameOf, work.files, work.read);
  return { root, at, law, config, from, memory, baseSetting, cacheWrites: false, ...work, kinds };
}

function ofRuleFile(tools: RunTools, cwd: string, rule: FileRule, folder: string | null): Opened {
  const root = folder === null ? openRoot(tools, cwd) : (findRoot(tools.disk, cwd) ?? realFolder(tools.disk, cwd));
  if (folder !== null) requireGit(tools.git, root);
  const base = folder === null ? { law: loadLaw(tools, root), ...loadConfigured(tools, root) } : lawFromFolder(tools, root, cwd, folder);
  const at = lawWithRule(tools, { root, cwd }, base, { ...rule, law: folder });
  const work = workFiles(tools, root);
  const { law, config, from, named, baseSetting, memory } = at;
  return { root, at, law, config, from, named, memory, baseSetting, cacheWrites: false, ...work, kinds: kindsOfRule(rule) };
}

// Law and config together, so that a name the config does not hold stops every command that opens the law.
function namesHeld(opened: Opened): Opened {
  const { law, kinds, at } = opened;
  const said = at?.nameOf === undefined && at !== null ? saidOf(at.ref) : '';
  const errors = reviewerNameErrors(law, opened, kinds.scripts, said);
  if (errors.length > 0) throw new Stop(at?.nameOf === undefined ? errors : asNamed(errors, at.nameOf));
  return opened;
}

export function openLaw(tools: RunTools, asked: LawAsked): Opened {
  return namesHeld(lawOpened(tools, asked));
}

function lawOpened(tools: RunTools, asked: LawAsked): Opened {
  const { cwd, lawFrom = null, lawFolder = null, ruleFile = null, withContext = true, named } = asked;
  if (ruleFile !== null) return ofRuleFile(tools, cwd, ruleFile, lawFolder);
  if (lawFolder !== null) return ofFolder(tools, cwd, lawFolder, named);
  const root = openRoot(tools, cwd);
  if (lawFrom !== null) return ofCommit(tools, root, lawFrom);
  const law = loadLaw(tools, root);
  named?.(law);
  const configured = loadConfigured(tools, root);
  return { root, at: null, law, ...configured, ...loadRuleFiles(tools, root, law, withContext) };
}
