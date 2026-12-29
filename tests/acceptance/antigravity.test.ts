import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fakeWrites } from '../harness/tool.ts';
import { F, F_PATH, pathWith, PROMPT_F, run, SECOND, withR, write } from './helpers.ts';
import { after, AGAIN, configOf, stopped, UNREACHABLE } from './program-bench.ts';
import { FAILED_MESSAGE } from './fake-reviewer.ts';

// The fake agy prints what agy 1.6.5 prints with --output-format stream-json (tests/live/antigravity.ts runs the real one).
const FAKE = `#!/usr/bin/env node
const { readFileSync, writeFileSync } = require('node:fs');
const args = process.argv.slice(2);
const mode = process.env.FAKE_AGY_MODE || 'answer';
if (args[0] === '--version') {
  process.stdout.write((process.env.FAKE_AGY_VERSION || '1.6.5') + '\\n');
  process.exit(0);
}
let stdin = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => (stdin += chunk));
process.stdin.on('end', () => {
  const event = (value) => process.stdout.write(JSON.stringify(value) + '\\n');
  const step = (type, extra) => event({ event: 'step_update', step_update: { step_type: type, state: 'DONE', ...extra } });
  const settings = args[args.indexOf('--settings') + 1];
  writeFileSync(process.env.FAKE_AGY_RECORD, JSON.stringify({ args, stdin, cwd: process.cwd(), agent: readFileSync('.agents/agents/lawcheck-review.md', 'utf8'), settings: readFileSync(settings, 'utf8'), env: process.env }));
  event({ event: 'init', init: { agent: 'lawcheck-review' } });
  step('user_input');
  if (mode === 'tool') {
    step('tool', { tool_name: 'write_file', state: 'ACTIVE' });
    setTimeout(() => {}, 60000);
    return;
  }
  if (mode === 'no-result') process.exit(0);
  if (mode === 'error') {
    event({ event: 'result', result: { status: 'ERROR', response: '', error: 'authentication failed or timed out' } });
    process.exit(1);
  }
  const prompt = JSON.parse(stdin).message.content;
  const file = prompt.slice(prompt.indexOf('\\n', prompt.lastIndexOf('\\n<file path=') + 1) + 1, prompt.lastIndexOf('\\n</file>') + 1);
  const findings = file.split('\\n').filter((line) => line.includes("Error('failed')")).map((line) => ({ line: Number(line.slice(0, line.indexOf('|'))), message: ${JSON.stringify(FAILED_MESSAGE)} }));
  step('agent_response');
  event({ event: 'result', result: { status: 'SUCCESS', response: JSON.stringify({ verdict: findings.length === 0 ? 'pass' : 'fail', findings }) + '\\n' } });
});
`;

function fake(dir: string, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const bin = join(dir, 'bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'agy'), FAKE);
  chmodSync(join(bin, 'agy'), 0o755);
  // npm and the installer put a program on Windows as a .cmd or an .exe; the fake is started through a .cmd of this shape.
  if (process.platform === 'win32') writeFileSync(join(bin, 'agy.cmd'), `@"${process.execPath}" "${join(bin, 'agy')}" %*\r\n`);
  fakeWrites(dir, ['record.json']);
  return { PATH: pathWith(bin), FAKE_AGY_RECORD: join(dir, 'record.json'), GEMINI_API_KEY: 'an-invented-key', ...extra };
}

const review = (r: string, env: NodeJS.ProcessEnv) => run(r, null, ['--review', '--base', 'main'], { env });
const refused = (message: string, next: string) => after(stopped(UNREACHABLE(message), 'reviewer-unreachable', `${next}, ${AGAIN}`), 1);

test('test 2684: a review through agy: the agent file and the settings lie where agy reads them, and the prompt goes whole over standard input', async () => {
  await withR(async (r, dir) => {
    write(r, F_PATH, F);
    const result = await review(r, fake(dir));
    assert.equal(result.stdout, SECOND);
    assert.equal(result.stderr, 'lawcheck: 1 reviewer call to antigravity-cli\n');
    assert.equal(result.code, 1);
    const seen = JSON.parse(readFileSync(join(dir, 'record.json'), 'utf8'));
    assert.deepEqual(seen.args.slice(0, 3), ['--agent', 'lawcheck-review', '--settings']);
    assert.equal(seen.agent.split('\n')[3], 'tools: []');
    assert.match(seen.settings, /"deny":\["read_file\(\*\)","write_file\(\*\)","command\(\*\)"/);
    assert.equal(JSON.parse(seen.stdin).message.content, PROMPT_F);
    assert.ok(!seen.args.join(' ').includes('clear-errors'), seen.args.join(' '));
    assert.equal(seen.env.GEMINI_API_KEY, 'an-invented-key');
    assert.ok(!existsSync(seen.cwd), seen.cwd);
  }, configOf('antigravity-cli'));
});

test('test 2685: agy reports a tool step: it is ended at once, and the answer is not used', async () => {
  await withR(async (r, dir) => {
    write(r, F_PATH, F);
    const result = await review(r, fake(dir, { FAKE_AGY_MODE: 'tool' }));
    const next = 'ask the user to change reviewer.provider in .lawcheck/config.yaml to another reviewer, and report this at https://github.com/krzysztofdudek/Lawcheck/issues';
    assert.equal(result.stdout, refused('agy started the tool write_file, which a review never needs, so its answer is not used', next));
    assert.equal(result.code, 2);
  }, configOf('antigravity-cli'));
});

test('test 2686: no result, a failed sign-in and an old agy each end the review with their reason', async () => {
  const cases: [NodeJS.ProcessEnv, string, string][] = [
    [{ FAKE_AGY_MODE: 'no-result' }, 'agy ended without an answer', 'ask the user to do what agy says, such as signing in or setting reviewer.model in .lawcheck/config.yaml to a model agy has'],
    [{ FAKE_AGY_MODE: 'error' }, 'authentication failed or timed out', 'ask the user to run agy login'],
    [{ FAKE_AGY_VERSION: '1.2.16' }, 'antigravity-cli needs agy 1.6.5 or later, and this is 1.2.16', 'ask the user to run agy update'],
  ];
  for (const [env, message, next] of cases) {
    await withR(async (r, dir) => {
      write(r, F_PATH, F);
      const result = await review(r, fake(dir, env));
      assert.equal(result.stdout, refused(message, next), message);
      assert.equal(result.code, 2, message);
      assert.equal(existsSync(join(dir, 'record.json')), env.FAKE_AGY_VERSION === undefined, message);
    }, configOf('antigravity-cli'));
  }
});
