import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { withFake } from './fake-reviewer.ts';
import { append, D, D_PATH, F, F_PATH, git, inTemp, LAW, lawcheck, makeR, makeSample, ROOT, write } from './helpers.ts';
import { platformSkip, startProgram } from '../harness/tool.ts';
import { edited, GIT_DIR, hook, json, NODE_DIR, nothing, Session, SYSTEM_ENV, withBench } from './plugin-bench.ts';
import { BROKEN_LAW, D_OUTPUT, TEST17_CHECK, editErrorHeader, editHeader, handBack, released, started, stopErrorHeader, stopHeader, withD } from './plugin-shared.ts';

function setRuleFile(s: string): void {
  appendFileSync(join(s, '.lawcheck/rules/no-console.mjs'), '// reviewed\n');
}

test('test 851: the end of a turn that added a waiver or changed the law tells the user once, and a waiver from before the turn is not named', async () => {
  const told = (text: string) => ({ systemMessage: `Lawcheck: in this turn the agent ${text}. Read them before you accept the turn.` });
  const legacy = (what: string) => `console.log('${what}'); // lawcheck-waive no-console -- a legacy call\n`;
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const session = new Session(bench, s);
    await session.prompt();
    write(s, 'src/core/shipping.ts', legacy('x'));
    append(s, '.lawcheck/law.yaml', '# a note\n');
    json(await session.stop(), told('added 1 waiver (no-console at src/core/shipping.ts:1) and changed .lawcheck/law.yaml'), 'the turn that adds them');
    nothing(await session.stop(), 'a second stop of the same turn');
    await session.prompt();
    append(s, 'src/core/shipping.ts', '// more\n');
    nothing(await session.stop(), 'a waiver written before the turn, in a file that differs from HEAD');
    git(s, 'add', '-A');
    git(s, 'commit', '-q', '-m', 'waiver');
    await session.prompt();
    append(s, 'src/core/shipping.ts', '// again\n');
    nothing(await session.stop(), 'a committed waiver');
    await session.prompt();
    write(s, D_PATH, D);
    append(s, 'src/core/shipping.ts', legacy('y'));
    setRuleFile(s);
    assert.equal((await session.stop()).json?.hookSpecificOutput?.hookEventName, 'Stop', 'the hand-back says nothing to the user');
    write(s, D_PATH, 'export const d = 1;\n');
    json(await session.stop(), told('added 1 waiver (no-console at src/core/shipping.ts:4) and changed .lawcheck/rules/no-console.mjs'), 'the stop that lets the agent finish');
  });
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const session = new Session(bench, s);
    await session.prompt();
    for (let i = 0; i < 7; i++) append(s, 'src/core/shipping.ts', legacy(String(i)));
    json(await session.stop(), told(`added 7 waivers (${[1, 2, 3, 4, 5].map((line) => `no-console at src/core/shipping.ts:${line}`).join(', ')} and 2 more)`));
  });
});

test('R-152: the end of a turn that deleted a file of the law names it, .lawcheck/law.yaml itself included, and a deleted rule file sends the agent back to fix the law', async () => {
  const told = (text: string) => ({ systemMessage: `Lawcheck: in this turn the agent ${text}. Read them before you accept the turn.` });
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    write(s, '.lawcheck/config.yaml', 'runner: global\n');
    git(s, 'add', '-A');
    git(s, 'commit', '-q', '-m', 'config');
    const session = new Session(bench, s);
    await session.prompt();
    rmSync(join(s, '.lawcheck/config.yaml'));
    json(await session.stop(), told('deleted .lawcheck/config.yaml'), 'a deleted config');
    nothing(await session.stop(), 'a second stop of the same turn');
    await session.prompt();
    rmSync(join(s, '.lawcheck/rules/no-todo.mjs'));
    append(s, 'src/cli/main.ts', '// end\n');
    const back = await session.stop();
    assert.ok(back.json?.hookSpecificOutput?.additionalContext.startsWith(`${stopErrorHeader()}\n\nlawcheck: ERROR  `), back.stdout);
    assert.match(back.json.hookSpecificOutput.additionalContext, /rule-missing-file/);
    write(s, '.lawcheck/law.yaml', LAW.replace('  no-todo:\n    why: A TODO without an issue number gets forgotten.\n    status: advisory\n', '').replaceAll('    rules: [no-todo]\n', ''));
    const after = await session.stop();
    assert.deepEqual(after.json, told('changed .lawcheck/law.yaml and deleted .lawcheck/rules/no-todo.mjs'), after.stdout + after.stderr);
  });
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const session = new Session(bench, join(s, 'src'));
    await session.prompt();
    rmSync(join(s, '.lawcheck/law.yaml'));
    json(await session.stop(), told('deleted .lawcheck/law.yaml'), 'the law deleted');
    nothing(await session.stop(), 'a second stop');
    await session.prompt();
    nothing(await session.stop(), 'the next turn, with no law');
    assert.deepEqual(bench.checks(), []);
  });
});

test('R-153: when the state folder holds a folder in place of the state file, the session start still gives the primer and tells the user that no reviewer is set', async () => {
  await withBench(async (bench, dir) => {
    const r = makeR(dir);
    rmSync(join(r, '.lawcheck/config.yaml'));
    const primed = (await lawcheck(r, ['prime'])).stdout.replace(/\n$/, '');
    mkdirSync(join(bench.data, 'sessions', 's1.json', 'held'), { recursive: true });
    const run = await new Session(bench, r).start();
    assert.equal(run.stderr, '');
    json(run, { ...started(primed), systemMessage: "Lawcheck: this repository has a reviewer rule, and .lawcheck/config.yaml sets no reviewer, so a plain lawcheck check and CI fail on every file a reviewer rule judges. Setting reviewer.provider and reviewer.model there is the user's decision; lawcheck docs providers lists the choices." });
  });
});

test('R-154: a prompt whose snapshot fails keeps what the session was told, so a notice told once does not come back', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    bench.remove('lawcheck');
    const session = new Session(bench, s);
    await session.prompt();
    append(s, 'src/cli/main.ts', '// end\n');
    json(await session.stop(), { systemMessage: 'Lawcheck: the check at the end of the turn did not run: lawcheck was not found.' });
    nothing(await session.prompt({ PATH: bench.bin }), 'a prompt where git cannot start');
    assert.equal(bench.state().told, true);
    assert.equal(bench.state().open, false);
    append(s, 'src/cli/main.ts', '// more\n');
    nothing(await session.stop(), 'told already');
  });
});

test('R-155: the message about no reviewer names the docs command of the runner the repository sets', async () => {
  await withBench(async (bench, dir) => {
    bench.runner('pnpm', 2);
    const r = makeR(dir);
    write(r, '.lawcheck/config.yaml', 'runner: pnpm\n');
    const run = await new Session(bench, r).start();
    assert.equal(run.code, 0, run.stderr);
    assert.equal(run.json?.systemMessage, "Lawcheck: this repository has a reviewer rule, and .lawcheck/config.yaml sets no reviewer, so a plain pnpm exec lawcheck check and CI fail on every file a reviewer rule judges. Setting reviewer.provider and reviewer.model there is the user's decision; pnpm exec lawcheck docs providers lists the choices.");
  });
});

test('R-156: a law error reaches the agent once per root, so an edit that passes in another root does not hand it over again', async () => {
  await withBench(async (bench, dir) => {
    const a = makeSample(join(dir, 'a'));
    const b = makeSample(join(dir, 'b'));
    write(a, '.lawcheck/law.yaml', BROKEN_LAW);
    const session = new Session(bench, a);
    const inB = () => session.run('edit', { tool_name: 'Write', tool_input: { file_path: join(b, 'src/cli/main.ts') }, tool_response: {} });
    json(await session.edit('.lawcheck/law.yaml'), edited(`${editErrorHeader('.lawcheck/law.yaml')}\n\n${TEST17_CHECK}`), 'the first break');
    append(b, 'src/cli/main.ts', '// end\n');
    nothing(await inB(), 'an edit that passes in the other root');
    append(a, 'src/cli/main.ts', '// end\n');
    nothing(await session.edit('src/cli/main.ts'), 'the same break, after an edit in the other root');
    write(a, '.lawcheck/law.yaml', LAW);
    nothing(await session.edit('.lawcheck/law.yaml'), 'the law fixed');
    write(a, '.lawcheck/law.yaml', BROKEN_LAW);
    json(await session.edit('.lawcheck/law.yaml'), edited(`${editErrorHeader('.lawcheck/law.yaml')}\n\n${TEST17_CHECK}`), 'the same break after a pass in its own root');
  });
});

test('test 176: a background agent keeps the turn open and says so; a background shell does not', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const session = new Session(bench, s);
    await session.prompt();
    write(s, D_PATH, D);
    json(await session.stop({ background_tasks: [{ id: 't1', type: 'subagent', status: 'running' }] }), {
      systemMessage: 'Lawcheck: the check at the end of the turn waits for the background task t1 (subagent), which may still be writing files. It runs the first time the agent finishes after that task ends.',
    });
    assert.deepEqual(bench.checks(), []);
    assert.equal(bench.state().open, true);
    json(await session.stop({ background_tasks: [] }), handBack(`${stopHeader()}\n\n${D_OUTPUT}`));
  });
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const session = new Session(bench, s);
    await session.prompt();
    write(s, D_PATH, D);
    const tasks = [{ id: 'b1', type: 'shell', status: 'running', description: 'npm run dev' }, { id: 'm1', type: 'monitor', status: 'running' }, { id: 't2', type: 'subagent', status: 'completed' }];
    json(await session.stop({ background_tasks: tasks }), handBack(`${stopHeader()}\n\n${D_OUTPUT}`));
    assert.deepEqual(bench.checks(), [['check', `./${D_PATH}`]]);
  });
});

test('test 177: no hook asks the reviewer', async () => {
  await withFake(async (fake) => {
    await withBench(async (bench, dir) => {
      const r = makeR(dir);
      write(r, F_PATH, F);
      const session = new Session(bench, r, 's1', { env: { LAWCHECK_REVIEWER_ENDPOINT: fake.url } });
      nothing(await session.edit(F_PATH), 'edit');
      await session.prompt();
      append(r, F_PATH, '// more\n');
      nothing(await session.stop(), 'stop');
      assert.ok(bench.checks().length === 2);
      assert.equal(fake.requests.length, 0);
      assert.equal(existsSync(join(r, '.lawcheck/verdicts')), false);
    });
  });
});

test('test 178: a failure of the hook itself', async () => {
  await withBench(async (bench, dir) => {
    for (const [event, input] of [['stop', 'not json'], ['nope', JSON.stringify({ session_id: 's1', cwd: dir, hook_event_name: 'Stop' })]] as const) {
      const run = await hook(bench, event, input, { expect: { stderr: /^Lawcheck plugin: [^\n]+\n$/ } });
      assert.equal(run.stdout, '', event);
      assert.match(run.stderr, /^Lawcheck plugin: /, event);
      assert.equal(run.code, 1, event);
    }
  });
});

test('test 179: the trial refuses to start without claude', async () => {
  await inTemp(async (dir) => {
    const empty = join(dir, 'tmp');
    mkdirSync(empty);
    const run = await startProgram([join(ROOT, 'tests', 'agent', 'run.ts')], ROOT, {}, {
      env: { PATH: [GIT_DIR, NODE_DIR].join(delimiter), ...SYSTEM_ENV, TMPDIR: empty, TEMP: empty, TMP: empty, HOME: dir },
      stderr: /claude/,
    }).ended;
    const result = { code: run.code, out: run.stdout + run.stderr };
    assert.equal(result.code, 2, result.out);
    assert.equal(result.out.trim().split('\n').length, 1, result.out);
    assert.match(result.out, /claude/);
    assert.deepEqual(readdirSync(empty), []);
  });
});

const BACKSLASH = 'src/core/back\\slash.js';

const BACKSLASH_OUTPUT = [
  'lawcheck: FAIL  1 error in 1 named file',
  '',
  "src/core/back\\\\slash.js:1  error[no-console]  writes to the terminal with console.log",
  '  why:  Only the command layer writes to the terminal.',
  '',
  'next: fix src/core/back\\\\slash.js:1',
].join('\n');

const BACKSLASH_LAW = LAW.replace('paths: ["src/**/*.ts", "!src/**/*.d.ts"]', 'paths: ["src/**/*.{ts,js}", "!src/**/*.d.ts"]');

test('S6-4: an edit of a file with a backslash in its name checks that file', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    write(s, '.lawcheck/law.yaml', BACKSLASH_LAW);
    writeFileSync(join(s, BACKSLASH), "console.log('x');\n");
    const run = await new Session(bench, s).edit(BACKSLASH);
    json(run, edited(`${editHeader('src/core/back\\\\slash.js')}\n\n${BACKSLASH_OUTPUT}`));
    assert.deepEqual(bench.checks(), [['check', './src/core/back\\\\slash.js']]);
  });
});

test('S6-6: a session_id of 5,000 characters keeps its state under its hash, and the hooks go on', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const id = 'x'.repeat(5000);
    const session = new Session(bench, s, id);
    nothing(await session.prompt(), 'prompt');
    const file = `${createHash('sha256').update(id).digest('hex')}.long.json`;
    assert.deepEqual(bench.sessions(), [file]);
    assert.equal(JSON.parse(readFileSync(join(bench.data, 'sessions', file), 'utf8')).open, true);
    write(s, D_PATH, D);
    json(await session.stop(), handBack(`${stopHeader()}\n\n${D_OUTPUT}`), 'stop');
    json(await session.stop(), withD(released()), 'the same output again is let go, so the state was read');
    nothing(await new Session(bench, s, 'y'.repeat(128)).prompt(), 'an id of 128 characters');
    assert.deepEqual(bench.sessions(), [file, `${'y'.repeat(128)}.json`].sort());
  });
});

test('S6-8: a byte-order mark before the runner line, and the hook and the tool read the same runner', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    bench.runner('npx', 2);
    write(s, '.lawcheck/config.yaml', '\ufeffrunner: npx\n');
    write(s, D_PATH, D);
    json(await new Session(bench, s).edit(D_PATH), edited(`${editHeader(D_PATH, 'npx --no-install lawcheck')}\n\n${D_OUTPUT}`));
    assert.deepEqual(bench.runners().map((r) => r.runner), ['npx']);
    const prime = await lawcheck(s, ['prime']);
    assert.ok(prime.stdout.split('\n')[0]!.endsWith(' Start it here as: npx --no-install lawcheck'), prime.stdout.split('\n')[0]);
    const checked = await lawcheck(s, ['check', `./${D_PATH}`]);
    assert.equal(checked.code, 1, checked.stdout);
  });
});

test('S6-10: the check before finishing sees a file whose name holds a line break', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const session = new Session(bench, s);
    await session.prompt();
    writeFileSync(join(s, 'src/core/new\nline.ts'), "console.log('x');\n");
    const run = await session.stop();
    assert.equal(run.code, 0, run.stderr);
    assert.equal(run.json?.hookSpecificOutput?.hookEventName, 'Stop', run.stdout);
    assert.deepEqual(bench.checks(), [['check', './src/core/new\\nline.ts']]);
    assert.ok(run.json.hookSpecificOutput.additionalContext.includes("src/core/new\\nline.ts:1  error[no-console]  writes to the terminal with console.log"));
  });
});

test('R-24: a file whose name starts with a double quote does not stop the check before finishing from seeing the rest', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const session = new Session(bench, s);
    await session.prompt();
    writeFileSync(join(s, '"q.ts'), 'export const q = 1;\n');
    write(s, D_PATH, D);
    const run = await session.stop();
    assert.equal(run.code, 0, run.stderr);
    assert.equal(run.json?.hookSpecificOutput?.hookEventName, 'Stop', run.stdout);
    assert.deepEqual(bench.checks(), [['check', './"q.ts', `./${D_PATH}`]]);
  });
});

test('S6-10: with the law below the top of the work tree, the check before finishing sees the turn\'s files', async () => {
  await withBench(async (bench, dir) => {
    const repo = makeSample(dir, { under: 'pkg' });
    const s = join(repo, 'pkg');
    const session = new Session(bench, s);
    await session.prompt();
    write(s, D_PATH, D);
    const run = await session.stop();
    assert.equal(run.code, 0, run.stderr);
    assert.equal(run.json?.hookSpecificOutput?.hookEventName, 'Stop', run.stdout);
    assert.deepEqual(bench.checks(), [['check', `./${D_PATH}`]]);
  });
});
