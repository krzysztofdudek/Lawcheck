import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROMPT, session, sessionProblem, SESSIONS, type Session } from '../harness/agent-session.ts';
import { parts, version } from '../release/parts.ts';

const PRIMED = 'Lawcheck checks this repository.\nThe law here: 1 type, 0 rules\n';

// An agent as the stand-in sees one: a program that posts what it is given to the address it is given.
const agent = (...bodies: object[]) => (url: string) => ({
  program: process.execPath,
  args: ['-e', 'const [url, ...bodies] = process.argv.slice(1); (async () => { for (const body of bodies) await (await fetch(url, { method: "POST", body })).text(); })()', `${url}/v1/messages`, ...bodies.map((body) => JSON.stringify(body))],
  env: {},
});

const ask = (context: string) => ({ messages: [{ role: 'user', content: [{ type: 'text', text: context }, { type: 'text', text: PROMPT }] }] });

const run = (...bodies: object[]): Promise<Session> => session(agent(...bodies), process.cwd(), process.env);

test('test 2370: a session is judged by the first request with the prompt, which must hold the text of lawcheck prime', async () => {
  assert.equal(sessionProblem(await run(ask(`SessionStart hook said:\n${PRIMED}`)), PRIMED), null);
  assert.equal(sessionProblem(await run({ probe: true }, ask(PRIMED)), PRIMED), null, 'a request without the prompt is not the one judged');
  const lacking = 'the first request does not hold the text of lawcheck prime';
  assert.equal(sessionProblem(await run(ask('no context'), ask(PRIMED)), PRIMED), lacking);
  assert.equal(sessionProblem(await run({ probe: true }), PRIMED), 'the agent sent the stand-in model no request with the prompt');
  assert.equal(sessionProblem(await run(ask('no context')), '\n'), 'lawcheck prime printed nothing to look for');
});

test('test 2371: each agent is given the address of the stand-in and no key but its own word', () => {
  for (const [name, command] of Object.entries(SESSIONS)) {
    const { args, env } = command('http://127.0.0.1:1');
    assert.ok([...args, ...Object.values(env)].some((value) => value!.includes('http://127.0.0.1:1')), name);
    assert.ok(args.includes(PROMPT), name);
    for (const [variable, value] of Object.entries(env)) if (variable.endsWith('_KEY')) assert.equal(value, 'stand-in', `${name}: ${variable}`);
  }
});

test('test 2372: each plugin part of the release gate starts its session with the package of the run', () => {
  const runs = parts().filter((part) => part.job === 'plugin').map((part) => part.run);
  assert.equal(runs.length, Object.keys(SESSIONS).length);
  for (const run of runs) assert.ok(run.endsWith(` . --program ./package/lawcheck-${version()}.tgz`), run);
});
