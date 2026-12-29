import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { DEFAULT_CONFIG } from '../../dist/core/settings/settings.js';
import { geminiCli } from '../../dist/adapters/providers/gemini-cli.js';
import { lastLine, noAnswerInTime, plainOutput, programFailure } from '../../dist/adapters/providers/program-answer.js';
import type { Ended } from '../../dist/adapters/providers/program-answer.js';
import { LAWCHECK_VARIABLES, programEnv, SIGN_IN_VARIABLES } from '../../dist/adapters/providers/program-environment.js';
import { hide } from '../../dist/keys.js';
import { lifetime } from '../../dist/thread.js';
import { writeFakeProgram } from '../acceptance/fake-reviewer.ts';

const failure = (name: string, ended: Ended, first: string | null = null) => programFailure(name, ended, hide, { first });
const ended = (code: number | null, signal: string | null, stdout: string, stderr: string) => ({ code, signal, stdout, stderr });

test('test 406: the last non-empty line', () => {
  assert.equal(lastLine('a\r\nb\r\n\r\n  \n'), 'b');
  assert.equal(lastLine('\n \n'), null);
});

test('test 406: a failure: the first reason given, else the last line of standard error, of standard output, then the exit', () => {
  assert.deepEqual(failure('p', ended(1, null, 'out', 'err'), 'given'), { failure: 'given', resend: false, fix: 'ask the user to do what p says, such as signing in or setting reviewer.model in .lawcheck/config.yaml to a model p has' });
  assert.deepEqual(failure('p', ended(1, null, 'out\n', 'one\ntwo\n')), { failure: 'two', resend: false, fix: 'ask the user to do what p says, such as signing in or setting reviewer.model in .lawcheck/config.yaml to a model p has' });
  assert.deepEqual(failure('p', ended(1, null, 'first\nlast\n', '')), { failure: 'last', resend: false, fix: 'ask the user to do what p says, such as signing in or setting reviewer.model in .lawcheck/config.yaml to a model p has' });
  assert.deepEqual(failure('p', ended(4, null, '', '')), { failure: 'p exited with 4', resend: false, fix: 'ask the user to start p by hand, since it ended with 4 and said nothing' });
  assert.deepEqual(failure('p', ended(null, 'SIGKILL', '', '')), { failure: 'p was ended by SIGKILL', resend: false, fix: 'ask the user to start p by hand, since it was ended by SIGKILL and said nothing' });
  assert.equal((failure('p', ended(1, null, '', 'x'.repeat(400))) as { failure: string }).failure.length, 300);
});

test('test 406: plain output: standard output is the answer after exit 0', () => {
  const read = plainOutput('p', hide);
  assert.deepEqual(read(ended(0, null, 'the answer\n', 'progress\n')), { answer: 'the answer\n' });
  assert.deepEqual(read(ended(0, null, '', '')), { answer: '' });
  assert.deepEqual(read(ended(1, null, 'half', 'ERROR: unexpected status 401\n')), { failure: 'ERROR: unexpected status 401', resend: false, fix: 'ask the user to do what p says, such as signing in or setting reviewer.model in .lawcheck/config.yaml to a model p has' });
  assert.deepEqual(read(ended(null, 'SIGTERM', '', '')), { failure: 'p was ended by SIGTERM', resend: false, fix: 'ask the user to start p by hand, since it was ended by SIGTERM and said nothing' });
});

test('test 406: the working folder and the folder aside are gone when the call ends, before the tool does', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lawcheck-program-'));
  try {
    const bin = writeFakeProgram(join(dir, 'bin'), 'gemini');
    const record = join(dir, 'record.json');
    // Windows spells the key Path, and a second PATH beside it would be the one never read.
    const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'PATH'));
    env.PATH = `${bin}${delimiter}${process.env.PATH ?? process.env.Path ?? ''}`;
    env.FAKE_GEMINI_RECORD = record;
    const asked = await geminiCli({ ...DEFAULT_CONFIG, provider: 'gemini-cli', timeout: 300, parallel: 1 }, env, { hide, lifetime }).ask('a prompt');
    assert.ok('answer' in asked, JSON.stringify(asked));
    const seen = JSON.parse(readFileSync(record, 'utf8')) as { args: string[]; cwd: string; stdin: string };
    assert.equal(seen.stdin, 'a prompt');
    assert.ok(!existsSync(seen.cwd), seen.cwd);
    assert.ok(!existsSync(dirname(seen.args[seen.args.indexOf('--policy') + 1]!)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("test 404: a program gets its own sign-in variables, and neither Lawcheck's nor another program's", () => {
  const own = { claude: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'], codex: ['OPENAI_API_KEY', 'CODEX_API_KEY'], gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'], copilot: ['COPILOT_GITHUB_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN', 'COPILOT_PROVIDER_API_KEY', 'COPILOT_PROVIDER_API_KEY_COMMAND', 'COPILOT_PROVIDER_BEARER_TOKEN'], agy: ['GEMINI_API_KEY'] };
  assert.deepEqual(SIGN_IN_VARIABLES, own);
  const every = Object.fromEntries([...LAWCHECK_VARIABLES, ...Object.values(own).flat()].map((name) => [name, 'v']));
  for (const [program, variables] of Object.entries(own)) {
    assert.deepEqual(Object.keys(programEnv({ PATH: '/bin', COPILOT_MODEL: 'm', ...every }, program, 'linux')).sort(), ['COPILOT_MODEL', 'PATH', ...variables].sort(), program);
  }
  assert.deepEqual(LAWCHECK_VARIABLES, ['LAWCHECK_REVIEWER_ENDPOINT', 'LAWCHECK_REVIEWER_KEY', 'LAWCHECK_SIGNING_KEY']);
  assert.deepEqual(programEnv({ Path: 'C:\\', openai_api_key: 'o', Lawcheck_Reviewer_Key: 'k', anthropic_api_key: 'a' }, 'claude', 'win32'), { Path: 'C:\\', anthropic_api_key: 'a' });
  assert.deepEqual(programEnv({ openai_api_key: 'o' }, 'claude', 'linux'), { openai_api_key: 'o' });
});

test('test 1764: a program that printed nothing is to be started by hand, and one out of time is run once more', () => {
  const silent = failure('codex', ended(1, null, '', '  \n')) as { failure: string; fix: string };
  assert.deepEqual([silent.failure, silent.fix], ['codex exited with 1', 'ask the user to start codex by hand, since it ended with 1 and said nothing']);
  const late = noAnswerInTime('codex', 300) as { fix: string };
  assert.equal(late.fix, 'run it once more; when it runs out of time again, ask the user to raise reviewer.timeout (now 300) in .lawcheck/config.yaml');
});
