import type { GitDoor } from '../../core/doors/git.js';
import { blobAt, blobById, blobsAt, blobsById, sizesOf, treeAt } from './blobs.js';
import { changedPaths, markedPaths } from './change.js';
import { convertedPaths } from './converted.js';
import type { Git } from './git.js';
import { currentBranch, hooksFolder, hooksSetting, remoteAddress, setHooksFolder } from './hooks.js';
import { trackedLinks } from './links.js';
import { nestedReason, nestedRepositories, repositoryHolding } from './nested.js';
import { fetchCommand, gitNext, lawLeftOut } from './next-steps.js';
import * as ask from './questions.js';

export function gitDoor(git: Git): GitDoor {
  return {
    version: (cwd) => ask.printedVersion(git, cwd),
    workTreeProblem: (root) => ask.workTreeProblem(git, root),
    workTreeTop: (root) => ask.workTreeTop(git, root),
    showPrefix: (dir) => ask.showPrefix(git, dir),
    listedPaths: (root) => ask.listedPaths(git, root),
    listFiles: (root, listed) => ask.listFiles(root, listed),
    ignoresPath: (root, path) => ask.ignoresPath(git, root, path),
    isTracked: (root, path) => ask.isTracked(git, root, path),
    hasHead: (root) => ask.hasHead(git, root),
    defaultBase: (root) => ask.defaultBase(git, root),
    mergeBase: (root, commit) => ask.mergeBase(git, root, commit),
    resolveCommit: (root, base) => ask.resolveCommit(git, root, base),
    remoteNames: (root) => ask.remoteNames(git, root),
    fetchesEveryBranch: (root, remote) => ask.fetchesEveryBranch(git, root, remote),
    isShallow: (root) => ask.isShallow(git, root),
    markedPaths: (root) => markedPaths(git, root),
    changedPaths: (root, base) => changedPaths(git, root, base),
    treeAt: (root, commit, paths) => treeAt(git, root, commit, paths),
    blobAt: (root, commit, path) => blobAt(git, root, commit, path),
    blobById: (root, id) => blobById(git, root, id),
    blobsAt: (root, commit, paths) => blobsAt(git, root, commit, paths),
    sizesOf: (root, ids) => sizesOf(git, root, ids),
    blobsById: (root, ids) => blobsById(git, root, ids),
    convertedPaths: (root, commit, paths) => convertedPaths(git, root, commit, paths),
    trackedLinks: (root) => trackedLinks(git, root),
    nestedRepositories,
    repositoryHolding,
    nestedReason,
    lawLeftOut: (cwd, law) => lawLeftOut(git, cwd, law),
    fetchCommand: (root, fetch) => fetchCommand(git, root, fetch),
    gitNext,
    hooksSetting: (root) => hooksSetting(git, root),
    hooksFolder: (root) => hooksFolder(git, root),
    setHooksFolder: (root, folder) => setHooksFolder(git, root, folder),
    currentBranch: (root) => currentBranch(git, root),
    remoteAddress: (root, remote) => remoteAddress(git, root, remote),
  };
}
