import { realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { fit } from '../lib/fit.mjs';
import { switchedOn } from '../lib/hosts.mjs';
import { runLawcheck } from '../lib/lawcheck.mjs';
import * as say from '../lib/messages.mjs';
import { nameOf } from '../lib/names.mjs';
import { findRoot, runnerAt } from '../lib/repository.mjs';
import { blank, hashOf, readState, stateFile, writeState } from '../lib/state.mjs';

function realFile(path) {
  try {
    if (!statSync(path).isFile()) return null;
    return join(realpathSync(dirname(path)), basename(path));
  } catch {
    return null;
  }
}

function nameIn(root, path) {
  const rel = relative(root, path);
  return sep === '\\' ? rel.split('\\').join('/') : nameOf(Buffer.from(rel));
}

function errorsOf(saved) {
  const errors = saved === null ? null : saved.last_error;
  return errors !== null && typeof errors === 'object' && !Array.isArray(errors) ? errors : {};
}

function forgetError({ file, saved, root }) {
  const errors = errorsOf(saved);
  if (!Object.hasOwn(errors, root)) return;
  const rest = { ...errors };
  delete rest[root];
  writeState(file, { ...saved, last_error: rest });
}

// An error of the tool comes back after every edit, so the agent reads the same one once.
function isNewError({ file, saved, root, promptId }, output) {
  if (file === null) return true;
  const errors = errorsOf(saved);
  const hash = hashOf(output);
  if (errors[root] === hash) return false;
  writeState(file, { ...(saved ?? blank(root, promptId)), last_error: { ...errors, [root]: hash } });
  return true;
}

export async function edit(input, run) {
  const { host, deadline } = run;
  if (!switchedOn(host, 'check_after_edit')) return null;
  const paths = host.editedFiles(input).map(realFile).filter((path) => path !== null);
  if (paths.length === 0) return null;
  const root = findRoot(dirname(paths[0]));
  if (root === null) return null;
  const runner = runnerAt(root);
  if ('bad' in runner) return null;
  const rels = paths.filter((path) => findRoot(dirname(path)) === root).map((path) => nameIn(root, path));
  const named = rels.map((rel) => `./${rel}`);
  const command = `${runner.cmd} check ${named.join(' ')}`;
  const result = await runLawcheck(runner, ['check', ...named], root, run);
  const done = (text) => host.context('PostToolUse', text);
  if (!result.ran) return result.late === true ? done(say.editLate(command, deadline.seconds)) : null;
  const file = stateFile(host.sessionId(input));
  const session = { file, saved: readState(file), root, promptId: host.promptId(input) };
  if (result.code !== 2) forgetError(session);
  else if (!isNewError(session, result.output)) return null;
  if (result.code === 0) return null;
  return done(fit(result.code === 1 ? say.editBreaks(rels, command) : say.editError(command), result.output, host.editLimit));
}
