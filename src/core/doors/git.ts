export class NoGit extends Error {
  constructor(message: string, readonly next?: string) {
    super(message);
  }
}

export class GitFailed extends Error {
  constructor(message: string, readonly status: number | null = null, readonly printed = '') {
    super(message);
  }
}

export interface TreeEntry {
  mode: string;
  type: string;
  id: string;
}

export interface Nested {
  dir: string;
  submodule: boolean;
}

export interface LeftOut {
  path: string;
  next: string;
  command: string;
}

export interface Fetch {
  remote: string;
  branch: string;
  shallow: boolean;
}

export interface TrackedLink {
  name: string;
  bytes: Buffer;
}

// core.hooksPath as git would use it: own says that this repository sets it, not the user, the machine or the environment.
export interface HooksSetting {
  value: string;
  own: boolean;
}

export interface GitDoor {
  // What git --version prints, or null when it ends with a failure.
  version(cwd: string): string | null;
  workTreeProblem(root: string): string | null;
  workTreeTop(root: string): string;
  showPrefix(dir: string): string;
  listedPaths(root: string): Set<string>;
  listFiles(root: string, listed: Set<string>): string[];
  ignoresPath(root: string, path: string): boolean;
  isTracked(root: string, path: string): boolean;
  hasHead(root: string): boolean;
  defaultBase(root: string): string | null;
  mergeBase(root: string, commit: string): string | null;
  resolveCommit(root: string, base: string): string | null;
  remoteNames(root: string): string[];
  fetchesEveryBranch(root: string, remote: string): boolean;
  isShallow(root: string): boolean;
  changedPaths(root: string, base: string): string[];
  // The paths a sparse checkout leaves out, and those marked assume-unchanged.
  markedPaths(root: string): Set<string>;
  treeAt(root: string, commit: string, paths: string[]): Map<string, TreeEntry>;
  blobAt(root: string, commit: string, path: string): Buffer | null;
  blobById(root: string, id: string): Buffer | null;
  blobsAt(root: string, commit: string, paths: string[]): Map<string, Buffer | null>;
  // Both take the ids of objects; one the clone does not hold has no size, and its bytes are null.
  sizesOf(root: string, ids: string[]): Map<string, number>;
  blobsById(root: string, ids: string[]): Map<string, Buffer | null>;
  // Those of the paths whose bytes in the commit are not the text a checkout of it gives.
  convertedPaths(root: string, commit: string, paths: string[]): Set<string>;
  trackedLinks(root: string): TrackedLink[];
  nestedRepositories(root: string, listed: Set<string>): Nested[];
  repositoryHolding(root: string, path: string, listed: Set<string>): Nested | null;
  nestedReason(nested: Nested): string;
  lawLeftOut(cwd: string, law: string): LeftOut | null;
  fetchCommand(root: string, fetch: Fetch): string | null;
  gitNext(dir: string, problem: string): { next: string; command?: string } | undefined;
  hooksSetting(root: string): HooksSetting | null;
  // The folder git takes hooks from, as git prints it, relative to the folder it was asked in.
  hooksFolder(root: string): string;
  // Sets core.hooksPath of the repository; answers what git printed when it could not.
  setHooksFolder(root: string, folder: string): string | null;
  currentBranch(root: string): string | null;
  remoteAddress(root: string, remote: string): string | null;
}
