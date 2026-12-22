export const noLaw = (setup) => `The Lawcheck plugin is on, and this directory has no law (.lawcheck/law.yaml here or above).\nWrite no law the user did not ask for. When the user asks for a law, or for Lawcheck to be set up, start the plugin's skill ${setup}.`;

// The line lawcheck prime prints when the law has a reviewer rule and .lawcheck/config.yaml sets no reviewer; an older Lawcheck prints none.
export const PRIME_NO_REVIEWER = '- not-reviewed: no reviewer is set in .lawcheck/config.yaml';

export function sentence(text) {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

export function badRunner(value) {
  return `This repository has a Lawcheck law (.lawcheck/law.yaml), and .lawcheck/config.yaml sets runner to '${value}'. The runner takes global, npx, pnpm, yarn or bun, so the plugin did not start Lawcheck.\nRead .lawcheck/law.yaml for the law, and tell the user that the runner setting is wrong.`;
}

export function primeNotRun(cmd, reason, install) {
  return `This repository has a Lawcheck law (.lawcheck/law.yaml), and ${cmd} prime did not run: ${sentence(reason)}\nInstall it with ${install}, then start a new session. Until then, read .lawcheck/law.yaml for the law.`;
}

export function noReviewer(cmd) {
  return `Lawcheck: this repository has a reviewer rule, and .lawcheck/config.yaml sets no reviewer, so a plain ${cmd} check and CI fail on every file a reviewer rule judges. Setting reviewer.provider and reviewer.model there is the user's decision; ${cmd} docs providers lists the choices.`;
}

export function tellAtStart(text) {
  return `Lawcheck: in your first answer, tell the user this message, word for word:\n\n${text}`;
}

export function moreLines(count) {
  return `... ${count} more ${count === 1 ? 'line' : 'lines'} not shown; run the command yourself to see them all`;
}

export function notFound(program) {
  return `${program} was not found`;
}

export function late(seconds) {
  return `it did not finish within ${seconds} seconds`;
}

export function noResult(ended) {
  return `it exited with ${ended} and printed no Lawcheck result`;
}

export function unknownEvent(event) {
  return `unknown event '${event}'; the hook answers session-start alone, so start a new session if this one began before the plugin was updated`;
}

export function unknownHost(words) {
  return `unknown arguments '${words}' after the event; the hook takes --host claude-code, --host codex or --host copilot there`;
}

export function notJson(problem) {
  return `the input is no JSON: ${problem}`;
}

export const NOT_OBJECT = 'the input is no JSON object';

export function hookFailed(text) {
  return `Lawcheck plugin: ${text}\n`;
}
