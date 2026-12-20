import { realpathSync } from 'node:fs';
import { sep } from 'node:path';
import { fit } from '../lib/fit.mjs';
import { startDir, switchedOn } from '../lib/hosts.mjs';
import { runLawcheck } from '../lib/lawcheck.mjs';
import * as say from '../lib/messages.mjs';
import { findRoot, runnerAt } from '../lib/repository.mjs';
import { changedInTurn, isRegular, snapshot } from '../lib/snapshot.mjs';
import { blank, hashOf, readState, samePrompt, stateFile, writeState } from '../lib/state.mjs';
import { turnChanges, turnMessage } from '../lib/turn.mjs';

const MOST_FILES = 1000;
const WRITERS = ['subagent', 'teammate', 'workflow'];

function writerIn(input) {
  const tasks = Array.isArray(input.background_tasks) ? input.background_tasks : [];
  return tasks.find((task) => task?.status === 'running' && WRITERS.includes(task?.type));
}

function turnOf(input, host, root) {
  const file = stateFile(host.sessionId(input));
  const saved = readState(file);
  const state = saved !== null && saved.root === root && saved.open === true ? saved : null;
  const promptId = host.promptId(input);
  const matches = state !== null && samePrompt(state.prompt_id, promptId);
  return { file, root, state, promptId, blocks: matches ? state.blocks : 0, last: matches ? state.last : null };
}

function writeTurn({ file, state, promptId }, changes) {
  if (state !== null) writeState(file, { ...state, prompt_id: promptId ?? state.prompt_id, ...changes });
}

function ended(turn, output) {
  writeTurn(turn, { open: false, blocks: turn.blocks, last: turn.last });
  return output;
}

function changedIn({ state, root }, deadline) {
  const now = snapshot(root, deadline);
  if ('problem' in now) return now;
  const before = state === null ? null : { head: state.head, files: state.files, started: state.started ?? 0 };
  return changedInTurn(root, before, now, deadline);
}

// The message about the waivers and the law of the turn stands under the output of the check.
function withTurn(output, { turn, changed, deadline }) {
  const text = turn.state === null ? null : turnMessage(turnChanges(turn.root, turn.state, changed, deadline));
  if (text === null) return output;
  return { systemMessage: output === null ? text : `${output.systemMessage}\n${text}` };
}

function notice({ file, root, promptId }, text) {
  if (file === null) return { systemMessage: text };
  const state = readState(file) ?? blank(root, promptId);
  if (state.told === true) return null;
  writeState(file, { ...state, told: true });
  return { systemMessage: text };
}

function lawDeleted(input, host) {
  const file = stateFile(host.sessionId(input));
  const saved = readState(file);
  if (saved === null || saved.open !== true || typeof saved.root !== 'string') return null;
  let here;
  try {
    here = realpathSync(startDir(input));
  } catch {
    return null;
  }
  if (here !== saved.root && !here.startsWith(saved.root.endsWith(sep) ? saved.root : saved.root + sep)) return null;
  writeState(file, { ...saved, open: false });
  return { systemMessage: turnMessage({ waivers: [], law: [], gone: ['.lawcheck/law.yaml'] }) };
}

// A turn the user stopped leaves its state open for the next prompt, which would take over the returns the stopped turn had used.
function forgetReturns(input, host) {
  const file = stateFile(host.sessionId(input));
  const saved = readState(file);
  if (saved !== null && saved.open === true) writeState(file, { ...saved, blocks: 0, last: null });
  return null;
}

function headerOf(code, changed, cmd) {
  if (code === 1) return say.stopBreaks(cmd);
  return changed.some((path) => path.startsWith('.lawcheck/')) ? say.stopLawError(cmd) : null;
}

function sendBack(found, { header, output, returned, cmd }) {
  const { turn, host } = found;
  const handBack = host.handBack(fit(header, output));
  if (turn.state === null) return returned ? null : handBack;
  const hash = hashOf(output);
  if (hash === turn.last || turn.blocks >= 3) return ended(turn, withTurn({ systemMessage: say.stillFails(cmd) }, found));
  writeTurn(turn, { open: true, blocks: turn.blocks + 1, last: hash });
  return handBack;
}

async function checkFiles(found, runner, input, run) {
  const { turn, changed } = found;
  const paths = changed.filter((path) => isRegular(turn.root, path));
  if (paths.length === 0) return ended(turn, withTurn(null, found));
  if (paths.length > MOST_FILES) {
    return ended(turn, withTurn({ systemMessage: say.tooManyFiles(paths.length, MOST_FILES, runner.cmd) }, found));
  }
  const result = await runLawcheck(runner, ['check', ...paths.map((path) => `./${path}`)], turn.root, run);
  if (!result.ran) {
    ended(turn, null);
    return withTurn(notice(turn, say.checkNotRun(result.reason)), found);
  }
  if (result.code === 0) return ended(turn, withTurn(null, found));
  const header = headerOf(result.code, changed, runner.cmd);
  if (header === null) {
    ended(turn, null);
    return withTurn(notice(turn, say.stopError(runner.cmd)), found);
  }
  return sendBack(found, { header, output: result.output, returned: run.host.returned(input), cmd: runner.cmd });
}

async function checkTurn(input, run) {
  const { host, deadline } = run;
  if (!switchedOn(host, 'check_before_stop')) return null;
  if (host.ends?.(input) === false) return forgetReturns(input, host);
  const root = findRoot(startDir(input));
  if (root === null) return lawDeleted(input, host);
  const runner = runnerAt(root);
  if ('bad' in runner) return null;
  const writing = writerIn(input);
  if (writing !== undefined) return { systemMessage: say.waitsForTask(writing.id, writing.type) };
  const turn = turnOf(input, host, root);
  const changed = changedIn(turn, deadline);
  if ('problem' in changed) {
    ended(turn, null);
    return notice(turn, say.gitFailed(changed.problem));
  }
  return checkFiles({ turn, changed, deadline, host }, runner, input, run);
}

// Copilot CLI ends a turn by itself only after 8 hand-backs in a row, and Cursor sets no limit on the hook of a plugin, so without the mark a message that comes back on every stop would send the agent back until then, or for ever.
function relay(input, host, text) {
  const file = stateFile(host.sessionId(input));
  const state = readState(file);
  if (state === null) return host.returned(input) ? null : host.handBack(say.tellAtEnd(text));
  if (state.relayed === true) return null;
  writeState(file, { ...state, relayed: true });
  return host.handBack(say.tellAtEnd(text));
}

export async function stop(input, run) {
  const output = await checkTurn(input, run);
  if (run.host.tellsUser || output === null || typeof output.systemMessage !== 'string') return output;
  return relay(input, run.host, output.systemMessage);
}
