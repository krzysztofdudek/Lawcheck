import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { append, atOnce, D, D_PATH, git, inTemp, lawcheck, makeSample, ROOT, write } from './helpers.ts';
import { example } from '../harness/examples.ts';
import { DEADLINES_VARIABLE, fakeWrites, platformSkip, startHook } from '../harness/tool.ts';
import { fakeGit, installedLawcheck } from '../harness/fakes.ts';
import { PAST_USER_SET_MS, TEST_HOOK_DEADLINES, USER_SET_DEADLINE_S } from '../numbers.ts';
import { LIMIT } from '../../plugin/hooks/lib/fit.mjs';
import { DEADLINES } from '../../plugin/hooks/lib/deadline.mjs';
import { LINE_LIMIT } from '../../plugin/hooks/lib/text.mjs';
import { ended, json, nothing, PLUGIN, Session, where, withBench } from './plugin-bench.ts';
import { deadlineScenario, startAndPromptScenario } from './plugin-deadlines.ts';
import type { HookRun } from './plugin-bench.ts';
import { D_OUTPUT, editHeader, handBack, started, stopHeader } from './plugin-shared.ts';

function specBlock(id: string): string {
  return example(id);
}

function walk(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path, base) : [relative(base, path).split(sep).join('/')];
  });
}

test('test 152: the files of the plugin', () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const plugin = JSON.parse(readFileSync(join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8'));
  const expectedPlugin = JSON.parse(specBlock('plugin-manifest'));
  expectedPlugin.version = manifest.version;
  assert.deepEqual(plugin, expectedPlugin);
  const marketplace = JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'marketplace.json'), 'utf8'));
  const expectedMarketplace = JSON.parse(specBlock('marketplace-manifest'));
  expectedMarketplace.plugins[0].source.ref = `v${manifest.version}`;
  assert.deepEqual(marketplace, expectedMarketplace);
  assert.equal(marketplace.plugins[0].description, plugin.description.replace('with Write, Edit or NotebookEdit', '(with Write, Edit or NotebookEdit in Claude Code, with apply_patch in Codex, with create or edit in Copilot CLI)').replace('Its skill, /lawcheck:setup, writes', 'Its skill writes').replace(/\.$/, '; you start it with /lawcheck:setup in Claude Code and in Copilot CLI, and with $lawcheck:setup in Codex.'));
  assert.deepEqual(JSON.parse(readFileSync(join(PLUGIN, 'hooks', 'hooks.json'), 'utf8')), JSON.parse(specBlock('hooks-manifest')));
  const files = walk(PLUGIN).sort();
  const modules = files.filter((file) => file.endsWith('.mjs'));
  assert.deepEqual(files.filter((file) => !file.endsWith('.mjs')), ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', '.plugin/plugin.json', 'LICENSE', 'hooks/codex.json', 'hooks/copilot.json', 'hooks/hooks.json', 'skills/setup/SKILL.md', 'skills/setup/agents/openai.yaml', 'skills/setup/references/advice.md', 'skills/setup/references/target.md']);
  assert.ok(modules.includes('hooks/lawcheck-hook.mjs'));
  for (const file of modules) {
    assert.ok(file === 'hooks/lawcheck-hook.mjs' || ['hooks/events', 'hooks/lib'].includes(dirname(file)), file);
    const source = readFileSync(join(PLUGIN, file), 'utf8');
    const specifiers = [...source.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/gm)].map((m) => m[1] ?? m[2] ?? m[3]!);
    assert.ok(specifiers.length > 0 || !/\b(import|export\s[^\n]*\sfrom)\b/.test(source), file);
    for (const specifier of specifiers) {
      const ok = specifier.startsWith('node:') || (/^\.\.?\//.test(specifier) && modules.includes(posix.join(dirname(file), specifier)));
      assert.ok(ok, `${file} imports ${specifier}`);
    }
    assert.doesNotMatch(source, /\brequire\(/, file);
  }
  assert.ok(!manifest.files.some((entry: string) => entry === 'plugin' || entry.startsWith('plugin/')));
});

test('test 163: the deadline, and a hook that is stopped', async () => {
  await deadlineScenario(TEST_HOOK_DEADLINES, 'started');
});

test('R-86: the session-start and prompt hooks each end at their own deadline', async () => {
  await startAndPromptScenario(TEST_HOOK_DEADLINES);
});

test('plugin-slice §5: the plugin ships deadlines of 25 seconds for session-start and edit, 15 for prompt and 145 for stop, each its timeout in hooks.json less 5', () => {
  const page = readFileSync(join(ROOT, 'docs', 'plugin.md'), 'utf8');
  const row = (hook: string): [number, number] => {
    const cells = new RegExp(`^\\| \`${hook}\` \\| [^|]+ \\| (\\d+) seconds \\| (\\d+) seconds \\|$`, 'm').exec(page);
    assert.ok(cells, `docs/plugin.md names the deadline of ${hook}`);
    return [Number(cells[1]), Number(cells[2])];
  };
  const less = 5;
  assert.ok(page.includes('The deadline ends five seconds before the time Claude Code gives the hook'));
  const rows = { 'session-start': row('SessionStart'), prompt: row('UserPromptSubmit'), edit: row('PostToolUse'), stop: row('Stop') };
  for (const [given, deadline] of Object.values(rows)) assert.equal(deadline, given - less);
  assert.deepEqual(DEADLINES, Object.fromEntries(Object.entries(rows).map(([event, [, deadline]]) => [event, deadline])));
  const hooks = JSON.parse(readFileSync(join(PLUGIN, 'hooks', 'hooks.json'), 'utf8')).hooks as Record<string, { hooks: { args: string[]; timeout: number }[] }[]>;
  const timeouts = Object.fromEntries(Object.values(hooks).flatMap((groups) => groups.flatMap((group) => group.hooks.map((entry) => [entry.args.at(-1)!, entry.timeout - less]))));
  assert.deepEqual(timeouts, DEADLINES);
});

test('test 1001: the limits docs/plugin.md states are the ones the hooks hold: 1,000 files, three hand-backs, 7 days of state, 9,000 characters and 2,000 characters a line', () => {
  const page = readFileSync(join(ROOT, 'docs', 'plugin.md'), 'utf8');
  const source = (name: string): string => readFileSync(join(PLUGIN, 'hooks', name), 'utf8');
  const stated = (pattern: RegExp): number => {
    const found = pattern.exec(page);
    assert.ok(found, `docs/plugin.md has no sentence that matches ${pattern}`);
    const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
    return words[found[1]!] ?? Number(found[1]!.replace(/,/g, ''));
  };
  const held = (name: string, pattern: RegExp): number => {
    const found = pattern.exec(source(name));
    assert.ok(found, `plugin/hooks/${name} has no code that matches ${pattern}`);
    return found.slice(1).map(Number).reduce((product, factor) => product * factor, 1);
  };
  assert.equal(stated(/the turn changed more than ([\d,]+) files/), held('events/stop.mjs', /^const MOST_FILES = (\d+);$/m));
  assert.equal(stated(/sends the agent back at most (\w+) times in a turn/), held('events/stop.mjs', /blocks >= (\d+)\)/));
  assert.equal(stated(/older than (\d+) days/) * 24 * 60 * 60 * 1000, held('lib/state.mjs', /^const WEEK = (\d+) \* (\d+) \* (\d+) \* (\d+) \* (\d+);$/m));
  assert.equal(stated(/at most ([\d,]+) characters/), LIMIT);
  assert.equal(stated(/each line longer than ([\d,]+) characters/), LINE_LIMIT);
});

test('R-87: the hook a user runs keeps its shipped deadline for every event when the variable of the test entry is set', async () => {
  const wait = `Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${PAST_USER_SET_MS});`;
  const waited = (run: HookRun, event: string) => assert.ok(run.ms >= PAST_USER_SET_MS, `${event}: the hook ended after ${run.ms} ms, before what it started answered`);
  // One folder and one clone of the sample per event, so that the waits of the events run at once and not one after another.
  await inTemp(async (base) => {
    // Each hook starts node three times; with a shared cache of compiled modules the later starts skip compiling.
    const userSet = { [DEADLINES_VARIABLE]: JSON.stringify(Object.fromEntries(Object.keys(DEADLINES).map((event) => [event, USER_SET_DEADLINE_S]))), NODE_COMPILE_CACHE: join(base, 'compiled') };
    fakeWrites(base, ['compiled/']);
    const sample = makeSample(base);
    const primed = (await lawcheck(sample, ['prime'], { NODE_COMPILE_CACHE: join(base, 'compiled') })).stdout.replace(/\n$/, '');
    const own = (dir: string): string => {
      const s = join(dir, 's');
      git(dir, 'clone', '-q', '--shared', sample, s);
      return s;
    };
    const events: [event: string, run: () => Promise<void>][] = [
      ['session-start and edit', () => withBench(async (bench, dir) => {
        const s = own(dir);
        bench.script('lawcheck', [wait, ...installedLawcheck(bench.logFile)]);
        const session = new Session(bench, s, 's1', { env: userSet });
        append(s, 'src/cli/main.ts', '// end\n');
        const [start, edit] = await Promise.all([session.start(), session.edit('src/cli/main.ts')]);
        json(start, started(primed), 'session-start');
        waited(start, 'session-start');
        nothing(edit, 'edit');
        waited(edit, 'edit');
        assert.deepEqual(bench.checks(), [['check', './src/cli/main.ts']]);
      })],
      ['prompt', () => withBench(async (bench, dir) => {
        const session = new Session(bench, own(dir), 's1', { env: userSet });
        fakeWrites(bench.bin, ['fake-git-waited']);
        const prompt = await session.prompt(fakeGit(bench.bin, where('git'), { firstWaitMs: PAST_USER_SET_MS }));
        nothing(prompt, 'prompt');
        waited(prompt, 'prompt');
        assert.equal(bench.state().open, true);
      })],
      ['stop', () => withBench(async (bench, dir) => {
        const s = own(dir);
        const session = new Session(bench, s, 's1', { env: userSet });
        nothing(await session.prompt(), 'prompt');
        write(s, D_PATH, D);
        bench.script('lawcheck', [wait, ...installedLawcheck(bench.logFile)]);
        const stop = await session.stop();
        json(stop, handBack(`${stopHeader()}\n\n${D_OUTPUT}`), 'stop');
        waited(stop, 'stop');
        assert.deepEqual(bench.checks(), [['check', `./${D_PATH}`]]);
      })],
    ];
    await atOnce(events, events.length, ([event]) => event, ([, run]) => run());
  });
});

test('R-88: the test entry of the hooks refuses a deadline as long as the shipped one, and no program a hook starts sees its variable', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    append(s, 'src/cli/main.ts', '// end\n');
    const input = new Session(bench, s).input('edit', { tool_name: 'Write', tool_input: { file_path: join(s, 'src/cli/main.ts') }, tool_response: {} });
    for (const [event, seconds] of Object.entries(DEADLINES)) {
      const refused = await startHook(event, input, bench.env(), { deadlines: { [event]: seconds }, stderr: `${DEADLINES_VARIABLE} gives ${event} ${seconds} seconds, and a test deadline is shorter than the shipped ${seconds}\n` }).ended;
      assert.equal(refused.code, 1, event);
      assert.equal(refused.stdout, '', event);
    }
    assert.deepEqual(bench.log(), []);
    const seen = join(dir, 'seen');
    fakeWrites(dir, ['seen']);
    bench.script('lawcheck', [`appendFileSync(${JSON.stringify(seen)}, JSON.stringify(process.env[${JSON.stringify(DEADLINES_VARIABLE)}] ?? null) + '\\n');`, ...installedLawcheck(bench.logFile)]);
    nothing(await startHook('edit', input, bench.env(), { deadlines: { edit: DEADLINES.edit - 1 } }).ended);
    assert.equal(readFileSync(seen, 'utf8'), 'null\n');
    assert.equal(bench.checks().length, 1);
  });
});

test('R-110: the edit hook given the longest deadline the test entry takes waits for a lawcheck slower than its test deadline, as the test of R-88 needs on a loaded runner', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    append(s, 'src/cli/main.ts', '// end\n');
    const input = new Session(bench, s).input('edit', { tool_name: 'Write', tool_input: { file_path: join(s, 'src/cli/main.ts') }, tool_response: {} });
    const slower = TEST_HOOK_DEADLINES.edit * 1000 + 500;
    bench.script('lawcheck', [`Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${slower});`, ...installedLawcheck(bench.logFile)]);
    const run = await startHook('edit', input, bench.env(), { deadlines: { edit: DEADLINES.edit - 1 } }).ended;
    nothing(run);
    assert.ok(run.ms >= slower, `the hook ended after ${run.ms} ms, before what it started answered`);
    assert.equal(bench.checks().length, 1);
  });
});

test('plugin-slice §5: the call ends 2 seconds after Lawcheck exits while a child holds its output', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    write(s, D_PATH, D);
    const pid = join(dir, 'child');
    fakeWrites(dir, ['child']);
    bench.script('lawcheck', [
      "const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: ['ignore', 'inherit', 'inherit'] });",
      `writeFileSync(${JSON.stringify(pid)}, String(c.pid));`,
      "process.stdout.write('lawcheck: PASS  1 named file\\n');",
      'c.unref();',
    ]);
    const run = await new Session(bench, s).edit(D_PATH);
    nothing(run);
    assert.ok(run.ms < 5000, String(run.ms));
    if (platformSkip('the child left behind is ended') === null) assert.ok(await ended(Number(readFileSync(pid, 'utf8').trim())));
  });
});

test('test 164: a long output is fitted', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    write(s, D_PATH, D);
    const body = Array.from({ length: 400 }, (_, i) => `${String(i + 1).padStart(3, '0')} ${'x'.repeat(56)}`);
    const printed = ['lawcheck: FAIL  400 errors in 1 named file', '', ...body, '', 'next: fix a.ts:1'];
    writeFileSync(join(dir, 'long.txt'), printed.join('\n') + '\n');
    bench.script('lawcheck', [`process.stdout.write(readFileSync(${JSON.stringify(join(dir, 'long.txt'))}));`, 'process.exitCode = 1;']);
    const run = await new Session(bench, s).edit(D_PATH);
    assert.equal(run.code, 0);
    const text: string = run.json.hookSpecificOutput.additionalContext;
    assert.ok([...text].length <= 9000, String([...text].length));
    const lines = text.split('\n');
    assert.equal(lines[0], editHeader(D_PATH));
    assert.equal(lines[1], '');
    assert.equal(lines[2], printed[0]);
    const more = lines[lines.length - 2]!;
    const k = /^\.\.\. (\d+) more lines? not shown; run the command yourself to see them all$/.exec(more);
    assert.ok(k, more);
    const kept = lines.slice(3, -2);
    assert.deepEqual(kept, printed.slice(1, 1 + kept.length));
    assert.equal(Number(k![1]), printed.length - 2 - kept.length);
    assert.equal(lines[lines.length - 1], 'next: fix a.ts:1');
    const nextOne = printed[1 + kept.length]!;
    assert.ok([...text].length + 1 + [...nextOne].length > 8999, 'the next line would not fit');
  });
});
