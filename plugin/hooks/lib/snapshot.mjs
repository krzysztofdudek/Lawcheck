import { spawnSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { bytesOfName, nameOf, onDisk, quotedLine } from './names.mjs';
import { findProgram } from './programs.mjs';

class NoSnapshot extends Error {}

export const OWN = '.lawcheck/.local/';

// git is looked for at the first command and not here, so a deadline that has passed is named before a git that is missing.
function repositoryAt(root, deadline) {
  return { root, deadline, program: null };
}

function gitProgram() {
  const others = Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'PATHEXT');
  return findProgram('git', { ...Object.fromEntries(others), PATHEXT: '.EXE' });
}

function git(repository, args, input) {
  const left = repository.deadline.left();
  if (left === 0) throw new NoSnapshot('the deadline passed before git could list the files');
  repository.program ??= gitProgram();
  if (repository.program === null) throw new NoSnapshot('git cannot be started (it is not on the PATH)');
  const result = spawnSync(repository.program, args, {
    cwd: repository.root,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
    input,
    maxBuffer: 1 << 30,
    timeout: left,
    killSignal: 'SIGKILL',
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
  });
  if (result.error) throw new NoSnapshot(`git cannot be started (${result.error.code ?? firstOf(result.error.message)})`);
  if (result.status === null) throw new NoSnapshot(`git ${args[0]} was stopped`);
  return result;
}

function firstOf(text) {
  return String(text).split(/\r?\n/).find((line) => line.trim() !== '') ?? '';
}

function exited(result, command) {
  const said = firstOf(result.stderr.toString('utf8'));
  return new NoSnapshot(`git ${command} exited with ${result.status}${said === '' ? '' : `: ${said}`}`);
}

function outputOfGit(repository, args, input) {
  const result = git(repository, args, input);
  if (result.status !== 0) throw exited(result, args[0]);
  return result.stdout;
}

function splitZ(buffer) {
  const paths = [];
  let start = 0;
  for (let i = 0; i < buffer.length; i++) {
    if (buffer[i] !== 0) continue;
    if (i > start) paths.push(nameOf(buffer.subarray(start, i)));
    start = i + 1;
  }
  return paths;
}

export function isRegular(root, path) {
  try {
    return lstatSync(onDisk(root, path)).isFile();
  } catch {
    return false;
  }
}

function headOf(repository) {
  const result = git(repository, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']);
  if (result.status === 0) return result.stdout.toString('utf8').trim();
  if (result.status === 1) return null;
  throw exited(result, 'rev-parse');
}

function pathsIn(repository, head) {
  if (head === null) return splitZ(outputOfGit(repository, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']));
  return [
    ...splitZ(outputOfGit(repository, ['diff', '-z', '--name-only', '--no-renames', '--relative', 'HEAD', '--'])),
    ...splitZ(outputOfGit(repository, ['ls-files', '-z', '--others', '--exclude-standard'])),
  ];
}

// The id of each file's content, or - for a path that is no regular file.
function idsOf(repository, paths) {
  const files = {};
  for (const path of paths) files[path] = '-';
  const hashed = paths.filter((path) => isRegular(repository.root, path));
  if (hashed.length === 0) return files;
  const prefix = outputOfGit(repository, ['rev-parse', '--show-prefix']).toString('utf8').replace(/\r?\n$/, '');
  const input = Buffer.concat(hashed.map((path) => quotedLine(prefix, bytesOfName(path))));
  const ids = outputOfGit(repository, ['hash-object', '--stdin-paths'], input).toString('utf8').split('\n');
  hashed.forEach((path, i) => {
    if (ids[i]) files[path] = ids[i];
  });
  return files;
}

function orProblem(read) {
  try {
    return read();
  } catch (error) {
    if (error instanceof NoSnapshot) return { problem: error.message };
    throw error;
  }
}

export function snapshot(root, deadline) {
  return orProblem(() => {
    const repository = repositoryAt(root, deadline);
    const head = headOf(repository);
    const paths = [...new Set(pathsIn(repository, head))].filter((path) => !path.startsWith(OWN));
    return { head, files: idsOf(repository, paths) };
  });
}

function tree(repository, head) {
  const out = new Map();
  if (head === null) return out;
  for (const entry of splitZ(outputOfGit(repository, ['ls-tree', '-r', '-z', head]))) {
    const tab = entry.indexOf('\t');
    out.set(entry.slice(tab + 1), entry.slice(0, tab).split(' ')[2]);
  }
  return out;
}

function commitsSince(repository, base, head, started) {
  return outputOfGit(repository, ['log', '--no-merges', '--format=%H %ct', `${base}..${head}`])
    .toString('utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.split(' '))
    .filter(([, time]) => Number(time) >= started)
    .map(([commit]) => commit);
}

function committedInTurn(repository, before, after) {
  if (before.head === null || after.head === null || before.head === after.head) return [];
  const fork = git(repository, ['merge-base', before.head, after.head]);
  if (fork.status !== 0) return [];
  const base = fork.stdout.toString('utf8').trim();
  return commitsSince(repository, base, after.head, before.started)
    .flatMap((commit) => splitZ(outputOfGit(repository, ['diff-tree', '--no-commit-id', '-r', '-z', '--name-only', '--no-renames', '--relative', commit, '--'])))
    .filter((path) => !path.startsWith(OWN));
}

// A file a snapshot does not list is as the commit of that snapshot holds it.
function idIn(repository, trees, shot, path) {
  if (Object.hasOwn(shot.files, path)) return shot.files[path];
  if (!trees.has(shot.head)) trees.set(shot.head, tree(repository, shot.head));
  return trees.get(shot.head).get(path) ?? '-';
}

function changedSince(repository, before, after) {
  const changed = new Set(committedInTurn(repository, before, after));
  const trees = new Map();
  for (const path of new Set([...Object.keys(before.files), ...Object.keys(after.files)])) {
    if (!changed.has(path) && idIn(repository, trees, before, path) !== idIn(repository, trees, after, path)) changed.add(path);
  }
  return [...changed];
}

export function changedInTurn(root, before, after, deadline) {
  return orProblem(() => {
    const changed = before === null ? Object.keys(after.files) : changedSince(repositoryAt(root, deadline), before, after);
    return changed.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  });
}

export function blobsAt(root, head, paths, deadline) {
  return orProblem(() => {
    const repository = repositoryAt(root, deadline);
    const ids = tree(repository, head);
    const blobs = new Map();
    for (const path of paths) {
      const id = ids.get(path);
      if (id === undefined) continue;
      const result = git(repository, ['cat-file', 'blob', id]);
      if (result.status === 0) blobs.set(path, result.stdout);
    }
    return { blobs };
  });
}
