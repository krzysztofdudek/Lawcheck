import type { Law } from '../../core/law/law.js';
import { kindsAt, lawAt } from './commit-law.js';
import type { LawAt } from './commit-law.js';
import { localConfigOfChange, packagesOfChange } from './commit-rules.js';
import { loadConfigured } from './configured.js';
import type { Configured } from './configured.js';
import { locate, requireGit } from './root.js';
import type { RunTools } from './run-tools.js';
import { loadRuleFiles, workFiles } from './work-files.js';
import type { RuleFiles } from './work-files.js';
import { loadLaw } from './work-law.js';

export interface LawAsked {
  cwd: string;
  // The commit --law-from names, whose law judges in place of the one in the work tree.
  lawFrom?: string | null;
  // Whether a context file that cannot be read ends the run here; a run that types the files reports it with theirs.
  withContext?: boolean;
  // Judges the words of the user that name a part of the law, before the settings and the rule files are read.
  named?: (law: Law) => void;
}

export interface Opened extends RuleFiles, Configured {
  root: string;
  law: Law;
  at: LawAt | null;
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
  const { config, from, baseSetting, memory } = at;
  return { root, at, law: at.law, config, from, baseSetting, memory, ...work, kinds: kindsAt(at, work.files, work.read) };
}

export function openLaw(tools: RunTools, { cwd, lawFrom = null, withContext = true, named }: LawAsked): Opened {
  const root = openRoot(tools, cwd);
  if (lawFrom !== null) return ofCommit(tools, root, lawFrom);
  const law = loadLaw(tools, root);
  named?.(law);
  const configured = loadConfigured(tools, root);
  return { root, at: null, law, ...configured, ...loadRuleFiles(tools, root, law, withContext) };
}
