import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { readWhole } from './adapters/disk/read-file.js';
import { errorResult, usageError } from './args.js';
import type { CheckContext, Result } from './args.js';
import { CONFIG_BYTES } from './core/report/limits.js';
import { CONFIG, LAW } from './core/report/paths.js';
import { runnerOf } from './core/settings/runners.js';
import { decode } from './core/text/lines.js';
import { hide } from './keys.js';
import { renderErrors } from './output/errors.js';
import { NO_LAW, primeJson, primeText, startLine, unreadLawText } from './output/prime.js';
import { noWords } from './steps/opening/args.js';
import type { Arguments } from './steps/opening/args.js';
import { configErrors } from './steps/opening/configured.js';
import { findRoot, requireGit } from './steps/opening/root.js';
import { loadRuleFiles } from './steps/opening/work-files.js';
import { loadLaw } from './steps/opening/work-law.js';
import { stopped } from './steps/running/stopped.js';
import { tools } from './thread.js';

function startPart(root: string): string {
  try {
    const bytes = readWhole(join(root, CONFIG), CONFIG);
    return bytes.length > CONFIG_BYTES ? '' : startLine(runnerOf(decode(bytes)));
  } catch {
    return '';
  }
}

function reviewerUnset(root: string): boolean {
  try {
    const read = configErrors(tools, root);
    return 'config' in read && read.config.provider === null;
  } catch {
    return false;
  }
}

export async function prime(args: Arguments, context: CheckContext, json: boolean): Promise<Result> {
  const extra = noWords(args);
  if (extra !== null) return usageError(extra, json, 'prime');
  const root = findRoot(context.cwd);
  const answer = (text: string, step: number | null): Result => ({
    code: 0,
    stdout: json ? primeJson(text, step) : text,
  });
  if (root === null) return answer(NO_LAW, null);
  const outcome = await stopped(() => {
    requireGit(tools.git, root);
    const law = loadLaw(tools.record, root);
    const { kinds, files } = loadRuleFiles(tools.git, root, law);
    // git lists nothing beyond a symbolic link, so a .lawcheck that is one says nothing of what git ignores.
    return { law, kinds, ignoredByGit: !files.includes(LAW) && !lstatSync(join(root, '.lawcheck')).isSymbolicLink() };
  });
  if ('errors' in outcome) {
    if (json) return errorResult(outcome.errors, true, 'prime');
    return { code: 2, stdout: unreadLawText(startPart(root), renderErrors(outcome.errors, { json, hide, command: 'prime', limit: 20 })) };
  }
  const { text, step } = primeText({ ...outcome, hide, start: startPart(root), noReviewer: reviewerUnset(root) });
  return answer(text, step);
}
