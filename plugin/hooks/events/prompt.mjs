import { startDir, switchedOn } from '../lib/hosts.mjs';
import { findRoot } from '../lib/repository.mjs';
import { snapshot } from '../lib/snapshot.mjs';
import { continued, nextPrompt, readState, stateFile, writeState } from '../lib/state.mjs';
import { marksAtStart } from '../lib/turn.mjs';

function opened(state, root, deadline) {
  const shot = snapshot(root, deadline);
  if ('problem' in shot) return state;
  const started = Math.floor(Date.now() / 1000);
  return { ...state, open: true, started, head: shot.head, files: shot.files, marks: marksAtStart(root, shot.files) };
}

export async function prompt(input, { host, deadline }) {
  if (!switchedOn(host, 'check_before_stop')) return null;
  const root = findRoot(startDir(input));
  if (root === null) return null;
  const file = stateFile(host.sessionId(input));
  if (file === null) return null;
  const old = readState(file);
  const state = nextPrompt(old, root, host.promptId(input));
  const goesOn = old !== null && old.root === root && old.open === true;
  writeState(file, goesOn ? continued(old, state) : opened(state, root, deadline));
  return null;
}
