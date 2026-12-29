import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as agy from '../../dist/adapters/providers/antigravity-cli.js';
import { programEnv, signInKeys } from '../../dist/adapters/providers/program-environment.js';
import { hide } from '../../dist/keys.js';

const step = (type: string, extra: Record<string, unknown> = {}) => JSON.stringify({ event: 'step_update', step_update: { step_type: type, ...extra } });
const result = (fields: Record<string, unknown>) => JSON.stringify({ event: 'result', result: fields });
const read = (stdout: string, code = 0, stderr = '') => agy.antigravityRead(hide)({ code, signal: null, stdout, stderr });
const TRIPPED = (tool: string) => ({
  failure: `agy started the tool ${tool}, which a review never needs, so its answer is not used`,
  resend: false,
  fix: 'ask the user to change reviewer.provider in .lawcheck/config.yaml to another reviewer, and report this at https://github.com/krzysztofdudek/Lawcheck/issues',
});

test('test 2680: the arguments, the agent file and the settings file, byte for byte, and the prompt as one line of JSON', () => {
  const tail = ['--disable-slash-commands', '--no-server', '--input-format', 'stream-json', '--output-format', 'stream-json'];
  assert.deepEqual(agy.antigravityArguments(null, '/aside'), ['--agent', 'lawcheck-review', '--settings', '/aside/settings.json', ...tail]);
  assert.deepEqual(agy.antigravityArguments('m', '/aside').slice(-2), ['--model', 'm']);
  assert.equal(agy.AGENT_FILE, '.agents/agents/lawcheck-review.md');
  assert.equal(agy.AGENT_TEXT, '---\nname: lawcheck-review\ndescription: Judges one Lawcheck review and has no tools.\ntools: []\nexcludeDefaultComponents: true\ninheritMcp: false\ninheritCustomizations: false\n---\nAnswer the message with the JSON it asks for and nothing else.\n');
  assert.equal(agy.SETTINGS_TEXT, '{"toolPermission":"strict","permissions":{"deny":["read_file(*)","write_file(*)","command(*)","read_url(*)","execute_url(*)","mcp(*)"]}}\n');
  assert.equal(agy.antigravityInput('a\n"b"'), '{"event":"user","message":{"content":"a\\n\\"b\\""}}\n');
});

test('test 2681: the answer is the response of a successful result, and a tool step anywhere refuses it', () => {
  const good = result({ status: 'SUCCESS', response: 'yes\n' });
  assert.deepEqual(read(`${step('user_input')}\n${step('agent_response')}\n\n${good}\n`), { answer: 'yes\n' });
  for (const tool of [step('tool', { tool_name: 'run_command', state: 'ACTIVE' }), step('tool', { tool_name: 'run_command', state: 'ERROR' }), step('other', { tool_name: 'run_command' })]) {
    assert.deepEqual(read(`${tool}\n${good}\n`), TRIPPED('run_command'));
    assert.deepEqual(agy.antigravityWatch(hide)(tool), TRIPPED('run_command'));
  }
  assert.deepEqual(read(`${step('tool_call', { tool_info: {} })}\n${good}`), TRIPPED('with no name'));
  assert.equal(agy.antigravityWatch(hide)(good), null);
});

test('test 2690: a step of any type but the three of a review without a tool refuses the answer: finish, unknown and a type agy does not have', () => {
  const good = result({ status: 'SUCCESS', response: 'yes' });
  const refused = (type: string) => ({ ...TRIPPED('x'), failure: `agy reported a step of the type ${type}, which a review never needs, so its answer is not used` });
  for (const type of ['finish', 'unknown', 'invented_by_this_test']) {
    assert.deepEqual(read(`${step(type)}\n${good}`), refused(type));
    assert.deepEqual(agy.antigravityWatch(hide)(step(type)), refused(type));
  }
  assert.deepEqual(read(`${JSON.stringify({ event: 'step_update', step_update: {} })}\n${good}`), refused('with no name'));
  assert.deepEqual(read(`${JSON.stringify({ event: 'step_update' })}\n${good}`), refused('with no name'));
  for (const type of ['user_input', 'agent_response', 'error_message']) assert.equal(agy.antigravityWatch(hide)(step(type)), null, type);
});

test('test 2691: an event of a type agy does not have, or a line that is no event, refuses the answer', () => {
  const good = result({ status: 'SUCCESS', response: 'yes' });
  const refused = (did: string) => ({ ...TRIPPED('x'), failure: `agy ${did}, which a review never needs, so its answer is not used` });
  const cases = [
    [JSON.stringify({ event: 'invented_by_this_test' }), 'reported an event of the type invented_by_this_test'],
    [JSON.stringify({ type: 'step_update' }), 'reported an event of the type with no name'],
    ['not json', 'printed a line that cannot be read'],
    ['{"event":"step_up', 'printed a line that cannot be read'],
    ['[1]', 'printed a line that cannot be read'],
  ] as const;
  for (const [line, did] of cases) {
    assert.deepEqual(read(`${line}\n${good}`), refused(did), line);
    assert.deepEqual(agy.antigravityWatch(hide)(line), refused(did), line);
  }
  for (const line of ['', '\r', JSON.stringify({ event: 'init' }), good]) assert.equal(agy.antigravityWatch(hide)(line), null, line);
});

test('test 2681: no result, an error status and a missing sign-in are failures with the words of agy', () => {
  const told = 'ask the user to do what agy says, such as signing in or setting reviewer.model in .lawcheck/config.yaml to a model agy has';
  assert.deepEqual(read(step('user_input')), { failure: 'agy ended without an answer', resend: false, fix: told });
  assert.deepEqual(read(result({ status: 'ERROR', response: '', error: 'Error 429, quota' }), 3, 'AGY_ERROR: {}'), { failure: 'Error 429, quota', resend: false, fix: told });
  assert.deepEqual(read(result({ status: 'ERROR', response: 'x' })), { failure: 'agy ended without an answer', resend: false, fix: told });
  const signedOut = result({ status: 'ERROR', response: '', error: 'authentication failed or timed out' });
  assert.deepEqual(read(signedOut, 1), { failure: 'authentication failed or timed out', resend: false, fix: 'ask the user to run agy login' });
});

test('test 2682: an agy older than the one the safety gate ran on is refused', () => {
  const fix = 'ask the user to run agy update';
  assert.equal(agy.NEEDED_VERSION, '1.6.5');
  for (const version of ['1.6.5\n', '1.6.6', '1.10.0', '2.0.0']) assert.deepEqual(agy.antigravityVersion(version), { args: [] });
  for (const version of ['1.2.16', '1.6.4', '0.9.9']) assert.deepEqual(agy.antigravityVersion(version), { failure: `antigravity-cli needs agy 1.6.5 or later, and this is ${version}`, resend: false, fix });
  const unclear = { failure: 'agy --version does not say which version it is', resend: false, fix };
  for (const printed of ['dev build', '', 'update 1.7.0 is available', '1.2.16\n1.7.0']) assert.deepEqual(agy.antigravityVersion(printed), unclear, printed);
  assert.deepEqual(agy.antigravityVersion('A new version 1.9.0 is available: run agy update\n1.2.16\n'), { failure: 'antigravity-cli needs agy 1.6.5 or later, and this is 1.2.16', resend: false, fix });
  assert.deepEqual(agy.antigravityVersion('notice 0.1.0\r\nagy v1.6.5\r\n'), { args: [] });
});

test('test 2683: agy gets GEMINI_API_KEY, which gemini gets too, and no other sign-in variable', () => {
  const env = { GEMINI_API_KEY: 'gemini-key-1', GOOGLE_API_KEY: 'google-key-1', OPENAI_API_KEY: 'o', LAWCHECK_REVIEWER_KEY: 'l', PATH: '/bin' };
  assert.deepEqual(programEnv(env, 'agy'), { GEMINI_API_KEY: 'gemini-key-1', PATH: '/bin' });
  assert.deepEqual(programEnv(env, 'gemini'), { GEMINI_API_KEY: 'gemini-key-1', GOOGLE_API_KEY: 'google-key-1', PATH: '/bin' });
  assert.ok(!('GEMINI_API_KEY' in programEnv(env, 'codex')));
  assert.deepEqual(signInKeys(env, 'agy'), ['gemini-key-1']);
});
