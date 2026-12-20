import { edit } from './events/edit.mjs';
import { prompt } from './events/prompt.mjs';
import { sessionStart } from './events/session-start.mjs';
import { stop } from './events/stop.mjs';
import { killCurrent } from './lib/call.mjs';
import { Deadline, DEADLINES } from './lib/deadline.mjs';
import { CURSOR, HOSTS } from './lib/hosts.mjs';
import * as say from './lib/messages.mjs';
import { absolutePath, NO_CURRENT_FOLDER } from './lib/programs.mjs';
import { firstLine, plainText } from './lib/text.mjs';

absolutePath(process.env);
if (process.platform === 'win32') process.env[NO_CURRENT_FOLDER] = '1';

const EVENTS = { 'session-start': sessionStart, prompt, edit, stop };

function readInput() {
  return new Promise((done, fail) => {
    const chunks = [];
    process.stdin.on('data', (chunk) => chunks.push(chunk));
    process.stdin.on('end', () => done(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', fail);
  });
}

function hostOf([flag, name, ...rest]) {
  if (flag === undefined) return HOSTS['claude-code'];
  return flag === '--host' && name !== undefined && Object.hasOwn(HOSTS, name) && rest.length === 0 ? HOSTS[name] : null;
}

function inputOf(text) {
  let input;
  try {
    input = JSON.parse(text);
  } catch (error) {
    throw new Error(say.notJson(firstLine(error.message)));
  }
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new Error(say.NOT_OBJECT);
  return input;
}

function endOnSignals(run) {
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
    process.on(signal, () => {
      killCurrent(run);
      process.exit(0);
    });
  }
}

async function main() {
  const [event = '', ...words] = process.argv.slice(2);
  const handler = Object.hasOwn(EVENTS, event) ? EVENTS[event] : null;
  const run = { host: hostOf(words), deadline: handler === null ? null : new Deadline(DEADLINES[event]), child: null };
  endOnSignals(run);
  const text = await readInput();
  if (handler === null) throw new Error(say.unknownEvent(event));
  if (run.host === null) throw new Error(say.unknownHost(words.join(' ')));
  const input = inputOf(text);
  if (words.length === 0 && typeof input.cursor_version === 'string') run.host = CURSOR;
  const output = await handler(input, run);
  if (output !== null) await new Promise((done) => process.stdout.write(JSON.stringify(output) + '\n', done));
}

main().then(
  () => process.exit(0),
  (error) => {
    process.stderr.write(say.hookFailed(plainText(firstLine(error?.message ?? error))), () => process.exit(1));
  },
);
