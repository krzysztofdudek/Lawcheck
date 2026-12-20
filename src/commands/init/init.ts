import { join, relative } from 'node:path';
import { Stop, usage } from '../../core/report/errors.js';
import { LAW } from '../../core/report/paths.js';
import { initJson, initText } from '../../output/init.js';
import type { Started } from '../../output/init.js';
import { noWords } from '../../steps/opening/args.js';
import type { Arguments } from '../../steps/opening/args.js';
import { ignoresNewLaw, makeLawFolder, requireRoom, writeNew } from '../../steps/opening/first-law.js';
import { belowTop, findRoot, realFolder, requireGit, WRITE_BY_HAND } from '../../steps/opening/root.js';
import { workFiles } from '../../steps/opening/work-files.js';
import type { Answer, CommandContext } from '../../steps/running/command.js';
import { stopped } from '../../steps/running/stopped.js';
import { GITIGNORE, lawText } from './law-text.js';

const IGNORE = '.lawcheck/.gitignore';

function alreadyHere(place: string): Stop {
  const next = 'lawcheck doctor  (shows how the law here stands)';
  return new Stop([{ code: 'already-initialized', file: place, line: null, message: 'a law already governs this directory', next }]);
}

function alreadyBelow(place: string): Stop {
  return new Stop([{ code: 'already-initialized', file: place, line: null, message: 'a law already governs a directory below this one', next: WRITE_BY_HAND }]);
}

function startLaw({ tools, version }: CommandContext, dir: string): Started {
  const { git, disk } = tools;
  requireGit(git, dir);
  const root = findRoot(disk, dir);
  if (root !== null) throw alreadyHere(relative(dir, join(root, LAW)).split('\\').join('/'));
  const below = workFiles(tools, dir).files.find((path) => path === LAW || path.endsWith(`/${LAW}`));
  if (below !== undefined) throw alreadyBelow(below);
  const prefix = belowTop(git, dir);
  requireRoom(disk, dir, IGNORE);
  makeLawFolder(disk, dir);
  if (!writeNew(disk, join(dir, LAW), lawText(version()), LAW)) throw alreadyHere(LAW);
  const isNew = writeNew(disk, join(dir, IGNORE), GITIGNORE, IGNORE);
  return { prefix, created: isNew ? [LAW, IGNORE] : [LAW], kept: isNew ? [] : [IGNORE], ignored: ignoresNewLaw(tools, dir) };
}

export async function init(args: Arguments, context: CommandContext): Promise<Answer> {
  const extra = noWords(args);
  if (extra !== null) return { errors: usage(extra).errors };
  const dir = realFolder(context.tools.disk, context.cwd);
  return stopped(() => {
    const started = startLaw(context, dir);
    return { code: 0, stdout: context.json ? initJson(started) : initText(started) };
  });
}
