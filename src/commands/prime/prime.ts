import { usage } from '../../core/report/errors.js';
import { renderErrors } from '../../output/errors.js';
import { NO_LAW, primeJson, primeText, startLine, unreadLawText } from '../../output/prime.js';
import { noWords } from '../../steps/opening/args.js';
import type { Arguments } from '../../steps/opening/args.js';
import { configErrors, runnerNamed } from '../../steps/opening/configured.js';
import { findRoot, requireGit } from '../../steps/opening/root.js';
import type { DiskDoor } from '../../core/doors/disk.js';
import type { RunTools } from '../../steps/opening/run-tools.js';
import { isLawIgnored, loadRuleFiles } from '../../steps/opening/work-files.js';
import { loadLaw } from '../../steps/opening/work-law.js';
import type { Answer, CommandContext, Result } from '../../steps/running/command.js';
import { stopped } from '../../steps/running/stopped.js';

const ERRORS_SHOWN = 20;

function startPart(disk: DiskDoor, root: string): string {
  const runner = runnerNamed(disk, root);
  return runner === null ? '' : startLine(runner);
}

function lacksReviewer(tools: RunTools, root: string): boolean {
  try {
    const read = configErrors(tools, root);
    return 'config' in read && read.config.provider === null;
  } catch {
    // prime starts a session, so settings that cannot be read leave the line out and end nothing; check names what is wrong with them.
    return false;
  }
}

export async function prime(args: Arguments, { cwd, json, tools }: CommandContext): Promise<Answer> {
  const extra = noWords(args);
  if (extra !== null) return { errors: usage(extra).errors };
  const { hide } = tools;
  const root = findRoot(tools.disk, cwd);
  const answer = (text: string, step: number | null): Result => ({ code: 0, stdout: json ? primeJson(text, step) : text });
  if (root === null) return answer(NO_LAW, null);
  const read = await stopped(() => {
    requireGit(tools.git, root);
    const law = loadLaw(tools, root);
    const { kinds, files } = loadRuleFiles(tools, root, law);
    return { law, kinds, ignoredByGit: isLawIgnored(tools.disk, root, files) };
  });
  if ('errors' in read) {
    if (json) return read;
    const start = startPart(tools.disk, root);
    return { code: 2, stdout: unreadLawText(start, renderErrors(read.errors, { json, hide, command: 'prime', limit: ERRORS_SHOWN })) };
  }
  const { text, step } = primeText({ ...read, hide, start: startPart(tools.disk, root), noReviewer: lacksReviewer(tools, root) });
  return answer(text, step);
}
