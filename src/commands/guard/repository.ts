import { join } from 'node:path';
import { CONFIG } from '../../core/report/paths.js';
import { packageOf, repositoryOf, textAt } from '../../steps/opening/guards.js';
import type { Repository } from '../../steps/opening/guards.js';
import { locate, requireGit } from '../../steps/opening/root.js';
import type { CommandContext } from '../../steps/running/command.js';
import { launcherFor, namesLawcheck } from '../../core/settings/hook-texts.js';
import type { Judged, Launcher } from '../../core/settings/hook-texts.js';

export function repositoryAt({ cwd, tools }: CommandContext): Repository {
  const root = locate(tools, cwd);
  requireGit(tools.git, root);
  return repositoryOf(tools, root, cwd);
}

export function launcherOf({ tools: { disk } }: CommandContext, { top, root }: Repository): Launcher {
  return launcherFor(textAt(disk, join(root, CONFIG)), [packageOf(disk, root), packageOf(disk, top)]);
}

// The base a hook judges against: base of the config, else origin/HEAD, else the current branch of origin.
export function hookBase({ tools: { git, disk } }: CommandContext, { top, root }: Repository): string {
  const settings = disk.readSettings(root, {});
  const set = 'base' in settings ? settings.base : null;
  return set ?? git.defaultBase(top) ?? `origin/${git.currentBranch(top) ?? 'main'}`;
}

export function judgedBy(context: CommandContext, repository: Repository): Judged {
  return { launcher: launcherOf(context, repository), base: hookBase(context, repository), prefix: repository.prefix };
}

// The lock of the package manager picks the install line, as docs/ci.md gives them.
interface Installing {
  repository: Repository;
  launcher: Launcher;
  version: string;
}

export interface Install {
  install: string[];
  // Whether it runs in the folder of the law, where the package.json that names lawcheck is.
  inLaw: boolean;
}

export function installLines({ tools: { disk } }: CommandContext, asked: Installing): Install {
  const { repository: { top, root }, launcher: { runner }, version } = asked;
  if (runner === 'global') return { install: [`npm install --global lawcheck@${version}`], inLaw: false };
  const atRoot = packageOf(disk, root);
  const inLaw = root !== top && atRoot !== null && namesLawcheck(atRoot);
  const has = (name: string): boolean => (inLaw && disk.isThere(join(root, name))) || disk.isThere(join(top, name));
  if (runner === 'bun') return { install: ['npm install --global bun', 'bun install'], inLaw };
  if (has('pnpm-lock.yaml')) return { install: ['corepack enable', 'pnpm install --frozen-lockfile'], inLaw };
  if (!has('yarn.lock')) return { install: ['npm install'], inLaw };
  const manager = (inLaw ? atRoot : packageOf(disk, top))?.packageManager;
  const berry = has('.yarnrc.yml') || (typeof manager === 'string' && /^yarn@(?:[2-9]|\d\d)/.test(manager));
  return { install: ['corepack enable', `yarn install ${berry ? '--immutable' : '--frozen-lockfile'}`], inLaw };
}
