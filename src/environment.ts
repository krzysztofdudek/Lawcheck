import { realpathSync } from 'node:fs';
import { LOADED_FROM } from './adapters/own-files/package.js';
import { findProgram } from './adapters/processes/find-program.js';
import type { ErrorItem } from './core/report/shapes.js';
import { git } from './thread.js';

export const OLDEST_NODE = 24;
export const OLDEST_GIT: readonly [number, number] = [2, 34];

export interface Runtime {
  node: string;
  bun: string | undefined;
  pnp: string | undefined;
  packageDir: string;
  // The node first on PATH, unless it is the program this run is on, as Bun's own stand-in for node is.
  nodeOnPath: string | null;
}

function otherNode(): string | null {
  const found = findProgram('node', process.env);
  if (found === null) return null;
  try {
    return realpathSync(found) === realpathSync(process.execPath) ? null : found;
  } catch {
    return found;
  }
}

export function runtimeNow(): Runtime {
  const versions = process.versions as Record<string, string | undefined>;
  return { node: process.versions.node, bun: versions.bun, pnp: versions.pnp, packageDir: LOADED_FROM, nodeOnPath: versions.bun === undefined ? null : otherNode() };
}

function refusal(message: string, next: string): ErrorItem {
  return { code: 'unsupported-environment', file: null, line: null, message, next };
}

export function runtimeRefusal(runtime: Runtime): ErrorItem | null {
  if (runtime.bun !== undefined) {
    if (runtime.nodeOnPath !== null) {
      return refusal(
        `this run is on Bun ${runtime.bun}, and Lawcheck runs on Node ${OLDEST_NODE} or later; the node first on the PATH is ${runtime.nodeOnPath}`,
        `start Lawcheck without --bun, as bun x --no-install lawcheck, so that it runs on ${runtime.nodeOnPath}, then run lawcheck check`,
      );
    }
    return refusal(
      `this run is on Bun ${runtime.bun}, and Lawcheck runs on Node ${OLDEST_NODE} or later; no node is on the PATH`,
      `install Node ${OLDEST_NODE} or later beside Bun, so that bun x starts Lawcheck on Node, then run lawcheck check`,
    );
  }
  const major = Number(runtime.node.split('.')[0]);
  if (!(major >= OLDEST_NODE)) {
    return refusal(`Node ${runtime.node} is older than ${OLDEST_NODE}, the oldest Node Lawcheck runs on`, `install Node ${OLDEST_NODE} or later, then run lawcheck check`);
  }
  // Yarn's Plug'n'Play keeps packages inside zip archives that only its own loader can open, and a runner of script rules starts with no loader. A Lawcheck installed elsewhere and started from a project that uses Plug'n'Play runs from its own folder and works.
  if (runtime.pnp !== undefined && /\.zip[\\/]/i.test(runtime.packageDir)) {
    return refusal(
      `Yarn Plug'n'Play is not supported: Lawcheck is served from the archive ${runtime.packageDir.split(/[\\/]/).find((part) => /\.zip$/i.test(part))}, which the runner of script rules cannot open`,
      'set nodeLinker: node-modules in .yarnrc.yml and run yarn install, then run lawcheck check',
    );
  }
  return null;
}

export function gitVersionOf(text: string): [number, number] | null {
  const found = /^git version (\d+)\.(\d+)/.exec(text.trim());
  return found === null ? null : [Number(found[1]), Number(found[2])];
}

export function gitRefusal(text: string): ErrorItem | null {
  const version = gitVersionOf(text);
  if (version === null) return null;
  const [major, minor] = version;
  const [oldestMajor, oldestMinor] = OLDEST_GIT;
  if (major > oldestMajor || (major === oldestMajor && minor >= oldestMinor)) return null;
  const oldest = `${oldestMajor}.${oldestMinor}`;
  return refusal(`git ${text.trim().slice('git version '.length)} is older than ${oldest}, the oldest git Lawcheck runs with`, `install git ${oldest} or later, then run lawcheck check`);
}

// A git that cannot start, or prints no version, is left to the command, which names it as no-git.
export function gitNow(cwd: string): string | null {
  try {
    const result = git.run(cwd, ['--version']);
    return result.status === 0 ? result.stdout.toString('utf8') : null;
  } catch {
    return null;
  }
}

export function environmentRefusal(runtime: Runtime, gitText: () => string | null): ErrorItem | null {
  const refused = runtimeRefusal(runtime);
  if (refused !== null) return refused;
  const text = gitText();
  return text === null ? null : gitRefusal(text);
}
