import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { append, D, D_PATH, lawcheck, makeR, makeSample, newRepository, write } from './helpers.ts';
import { CursorSession, edited, json, nothing, PLUGIN, withBench } from './plugin-bench.ts';
import type { HookRun } from './plugin-bench.ts';
import { D_OUTPUT, NO_ROOT, blocked, editHeader, released, started, stopHeader, withD } from './plugin-shared.ts';

const relayed = (text: string) => ({ decision: 'block', reason: `Lawcheck: before you finish, tell the user this message, word for word, then finish:\n\n${text}` });

test('test 970: the hooks of the Claude Code plugin hold only what Cursor maps, and Cursor names the edit tool Write', () => {
  const hooks = JSON.parse(readFileSync(join(PLUGIN, 'hooks', 'hooks.json'), 'utf8')).hooks;
  assert.deepEqual(Object.keys(hooks), ['SessionStart', 'UserPromptSubmit', 'PostToolUse', 'Stop']);
  const matcher = new RegExp(hooks.PostToolUse[0].matcher);
  assert.ok(matcher.test('Write'), 'Cursor gives a file edit the tool name Write');
  for (const [name, groups] of Object.entries(hooks) as [string, any[]][]) {
    for (const group of groups) for (const entry of group.hooks) assert.deepEqual([name, entry.type, entry.command, entry.args.length > 0 && entry.args[0].startsWith('${CLAUDE_PLUGIN_ROOT}/hooks/')], [name, 'command', 'node', true]);
  }
});

test('test 971: in Cursor, the session start and the prompt, run from the plugin\'s folder, find the law in the workspace the input names', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const primed = (await lawcheck(s, ['prime'])).stdout.replace(/\n$/, '');
    const session = new CursorSession(bench, s);
    json(await session.start(), started(primed), 'the session start');
    nothing(await session.prompt(), 'the prompt');
    assert.equal(bench.state('u1').open, true);
    const lawless = newRepository(join(dir, 'lawless'));
    json(await new CursorSession(bench, lawless, 'u2').start(), started(NO_ROOT), 'a workspace with no law');
  });
});

test('test 972: in Cursor, the edit hook checks a file the Write tool wrote, and leaves other tools alone', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const session = new CursorSession(bench, s);
    write(s, D_PATH, D);
    json(await session.edit(D_PATH), edited(`${editHeader(D_PATH)}\n\n${D_OUTPUT}`), 'a file written');
    assert.deepEqual(bench.checks(), [['check', `./${D_PATH}`]]);
    bench.clearLog();
    nothing(await session.run('edit', { tool_name: 'Shell', tool_input: { command: 'cat > src/core/discount.ts', cwd: s } }), 'a shell command');
    nothing(await session.edit('src/core/gone.ts'), 'a file that is not on disk');
    assert.deepEqual(bench.log(), []);
  });
});

test('test 973: in Cursor, the stop hook sends the agent back by decision block, three returns per turn, and a stop that is not completed does nothing', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const session = new CursorSession(bench, s);
    nothing(await session.prompt(), 'the prompt');
    write(s, D_PATH, D);
    nothing(await session.stop({ status: 'aborted' }), 'the user stopped the agent');
    nothing(await session.stop({ status: 'error' }), 'the agent ended with an error');
    assert.deepEqual(bench.log(), []);
    json(await session.stop(), blocked(`${stopHeader()}\n\n${D_OUTPUT}`), 'the first stop');
    const runs: HookRun[] = [];
    for (let i = 1; i < 5; i++) {
      append(s, D_PATH, 'console.log(1);\n');
      runs.push(await session.stop({ loop_count: i }));
    }
    for (const run of runs.slice(0, 2)) assert.equal(run.json?.decision, 'block', run.stdout);
    assert.equal(bench.state('u1').blocks, 3);
    json(runs[2]!, relayed(withD(released()).systemMessage), 'the fourth stop of the turn tells the user that the check still fails');
    nothing(runs[3]!, 'a stop after that tells nothing more');
  });
});

test('test 974: in Cursor, the message of the end of a turn reaches the user through the agent once, and with no state a follow-up is not sent back again', async () => {
  const legacy = "console.log('x'); // lawcheck-waive no-console -- a legacy call\n";
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const session = new CursorSession(bench, s);
    await session.prompt();
    write(s, 'src/core/shipping.ts', legacy);
    json(await session.stop(), relayed('Lawcheck: in this turn the agent added 1 waiver (no-console at src/core/shipping.ts:1). Read them before you accept the turn.'), 'the turn that adds a waiver');
    nothing(await session.stop({ loop_count: 1 }), 'the stop after the follow-up');
  });
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const session = new CursorSession(bench, s);
    write(s, D_PATH, D);
    json(await session.stop(), blocked(`${stopHeader()}\n\n${D_OUTPUT}`), 'a turn the prompt hook never saw');
    nothing(await session.stop({ loop_count: 1 }), 'the follow-up of that turn');
  });
  await withBench(async (bench, dir) => {
    const r = makeR(dir);
    rmSync(join(r, '.lawcheck/config.yaml'));
    const primed = (await lawcheck(r, ['prime'])).stdout.replace(/\n$/, '');
    const said = "Lawcheck: this repository has a reviewer rule, and .lawcheck/config.yaml sets no reviewer, so a plain lawcheck check and CI fail on every file a reviewer rule judges. Setting reviewer.provider and reviewer.model there is the user's decision; lawcheck docs providers lists the choices.";
    json(await new CursorSession(bench, r).start(), started(`${primed}\n\nLawcheck: in your first answer, tell the user this message, word for word:\n\n${said}`), 'the start with no reviewer');
    json(await new CursorSession(bench, r).start(), started(primed), 'the same session again');
  });
});

test('test 975: in Cursor, a prompt event between the follow-up messages keeps the three returns of the turn', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const session = new CursorSession(bench, s);
    nothing(await session.prompt(), 'the prompt of the user');
    write(s, D_PATH, D);
    json(await session.stop(), blocked(`${stopHeader()}\n\n${D_OUTPUT}`), 'the first stop');
    const runs: HookRun[] = [];
    for (let i = 1; i < 4; i++) {
      append(s, D_PATH, 'console.log(1);\n');
      nothing(await session.prompt(), 'the prompt of a follow-up message');
      runs.push(await session.stop({ loop_count: i }));
    }
    for (const run of runs.slice(0, 2)) assert.equal(run.json?.decision, 'block', run.stdout);
    assert.equal(bench.state('u1').blocks, 3);
    json(runs[2]!, relayed(withD(released()).systemMessage), 'the fourth stop of the turn');
  });
});

test('test 976: in Cursor, a turn the user stopped leaves its returns behind, and the next turn has its three', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const session = new CursorSession(bench, s);
    nothing(await session.prompt(), 'the prompt');
    write(s, D_PATH, D);
    assert.equal((await session.stop()).json?.decision, 'block');
    append(s, D_PATH, 'console.log(1);\n');
    assert.equal((await session.stop({ loop_count: 1 })).json?.decision, 'block');
    assert.equal(bench.state('u1').blocks, 2);
    nothing(await session.stop({ status: 'aborted', loop_count: 2 }), 'the user stops the agent');
    assert.equal(bench.state('u1').blocks, 0);
    assert.equal(bench.state('u1').open, true, 'the note of the turn stays, as after a turn that ended with no stop');
    nothing(await session.prompt(), 'the prompt of the next turn');
    append(s, D_PATH, 'console.log(2);\n');
    assert.equal((await session.stop()).json?.decision, 'block');
    assert.equal(bench.state('u1').blocks, 1);
  });
});
