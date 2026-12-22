import { realpathSync } from 'node:fs';
import { LOADED_FROM } from './adapters/own-files/package.js';
import { findProgram } from './adapters/processes/find-program.js';
import type { Runtime } from './steps/opening/environment.js';

function otherNode(): string | null {
  const found = findProgram('node', process.env);
  if (found === null) return null;
  try {
    return realpathSync(found) === realpathSync(process.execPath) ? null : found;
  } catch {
    // A node that cannot be resolved counts as another node, so it is named.
    return found;
  }
}

export function runtimeNow(): Runtime {
  const versions = process.versions as Record<string, string | undefined>;
  const nodeOnPath = versions.bun === undefined ? null : otherNode();
  return { node: process.versions.node, bun: versions.bun, pnp: versions.pnp, packageDir: LOADED_FROM, nodeOnPath };
}
