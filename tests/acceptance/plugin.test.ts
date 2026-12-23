import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { lawcheck, makeSample, ROOT } from './helpers.ts';
import { example } from '../harness/examples.ts';
import { DEADLINE_VARIABLE, fakeWrites, platformSkip, startHook } from '../harness/tool.ts';
import { installedLawcheck } from '../harness/fakes.ts';
import { PAST_USER_SET_MS, TEST_HOOK_DEADLINE_S, USER_SET_DEADLINE_S } from '../numbers.ts';
import { LIMIT } from '../../plugin/hooks/lib/fit.mjs';
import { DEADLINE } from '../../plugin/hooks/lib/deadline.mjs';
import { LINE_LIMIT } from '../../plugin/hooks/lib/text.mjs';
import { ended, HOOK, json, PLUGIN, Session, withBench } from './plugin-bench.ts';
import { variableOf } from '../../plugin/hooks/lib/programs.mjs';
import { deadlineScenario } from './plugin-deadlines.ts';
import { started } from './plugin-shared.ts';
import { isAhead } from '../../site/landing/fragments.ts';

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
  const next = JSON.parse(specBlock('marketplace-manifest-next'));
  assert.equal(next.plugins[0].description, plugin.description.replace('Its skill, /lawcheck:setup, writes', 'Its skill writes').replace(/\.$/, '; you start it with /lawcheck:setup in Claude Code and in Copilot CLI, and with $lawcheck:setup in Codex.'));
  // The entry offers the plugin of the last release, so its text changes only in the version commit, which leaves nothing under Unreleased (design/decisions.md, 242).
  const released = JSON.parse(specBlock('marketplace-manifest'));
  if (!isAhead(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'))) assert.deepEqual(released, next, 'the version commit moves the text of the marketplace to the plugin it releases: copy marketplace-manifest-next to marketplace-manifest and to .claude-plugin/marketplace.json');
  released.plugins[0].source.ref = `v${manifest.version}`;
  assert.deepEqual(marketplace, released);
  assert.deepEqual(JSON.parse(readFileSync(join(PLUGIN, 'hooks', 'hooks.json'), 'utf8')), JSON.parse(specBlock('hooks-manifest')));
  const files = walk(PLUGIN).sort();
  const modules = files.filter((file) => file.endsWith('.mjs'));
  assert.deepEqual(files.filter((file) => !file.endsWith('.mjs')), ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', '.plugin/plugin.json', 'LICENSE', 'hooks/codex.json', 'hooks/copilot.json', 'hooks/hooks.json', 'skills/setup/SKILL.md', 'skills/setup/agents/openai.yaml', 'skills/setup/references/advice.md', 'skills/setup/references/target.md']);
  assert.ok(modules.includes('hooks/lawcheck-hook.mjs'));
  for (const file of modules) {
    assert.ok(file === 'hooks/lawcheck-hook.mjs' || dirname(file) === 'hooks/lib', file);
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
  await deadlineScenario(TEST_HOOK_DEADLINE_S, 'started');
});

test('plugin-slice §5: the plugin ships a deadline of 25 seconds, its timeout in the settings of every agent less 5, and docs/plugin.md states it with the 9,000 characters of a text and the 2,000 of a line', () => {
  const page = readFileSync(join(ROOT, 'docs', 'plugin.md'), 'utf8');
  const stated = (pattern: RegExp): number => {
    const found = pattern.exec(page);
    assert.ok(found, `docs/plugin.md has no sentence that matches ${pattern}`);
    return Number(found[1]!.replace(/,/g, ''));
  };
  assert.equal(DEADLINE.seconds, 25);
  assert.equal(stated(/After (\d+) seconds, the hook stops Lawcheck/), DEADLINE.seconds);
  assert.equal(stated(/Claude Code gives the hook (\d+) seconds/), DEADLINE.seconds + 5);
  for (const file of ['hooks.json', 'codex.json', 'copilot.json']) {
    const timeouts = [...readFileSync(join(PLUGIN, 'hooks', file), 'utf8').matchAll(/"timeout(?:Sec)?": (\d+)/g)].map((found) => Number(found[1]));
    assert.deepEqual(timeouts, [DEADLINE.seconds + 5], file);
  }
  assert.equal(stated(/at most ([\d,]+) characters/), LIMIT);
  assert.equal(stated(/each line longer than ([\d,]+) characters/), LINE_LIMIT);
});

test('R-87: the hook a user runs keeps its shipped deadline for every event when the variable of the test entry is set', async () => {
  const wait = `Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${PAST_USER_SET_MS});`;
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const primed = (await lawcheck(s, ['prime'])).stdout.replace(/\n$/, '');
    bench.script('lawcheck', [wait, ...installedLawcheck(bench.logFile)]);
    const run = await new Session(bench, s, 's1', { env: { [DEADLINE_VARIABLE]: String(USER_SET_DEADLINE_S) } }).start();
    json(run, started(primed));
    assert.ok(run.ms >= PAST_USER_SET_MS, `the hook ended after ${run.ms} ms, before what it started answered`);
  });
});

test('R-88: the test entry of the hooks refuses a deadline as long as the shipped one, and no program a hook starts sees its variable', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const input = new Session(bench, s).input();
    const refused = await startHook('session-start', input, bench.env(), { deadline: DEADLINE.seconds, stderr: `${DEADLINE_VARIABLE} gives ${DEADLINE.seconds} seconds, and a test deadline is shorter than the shipped ${DEADLINE.seconds}\n` }).ended;
    assert.equal(refused.code, 1);
    assert.equal(refused.stdout, '');
    assert.deepEqual(bench.log(), []);
    const seen = join(dir, 'seen');
    fakeWrites(dir, ['seen']);
    bench.script('lawcheck', [`appendFileSync(${JSON.stringify(seen)}, JSON.stringify(process.env[${JSON.stringify(DEADLINE_VARIABLE)}] ?? null) + '\\n');`, ...installedLawcheck(bench.logFile)]);
    const run = await startHook('session-start', input, bench.env(), { deadline: DEADLINE.seconds - 1 }).ended;
    assert.equal(run.code, 0, run.stderr);
    assert.equal(readFileSync(seen, 'utf8'), 'null\n');
    assert.deepEqual(bench.log(), [{ args: ['prime'], cwd: s }]);
  });
});

test('plugin-slice §5: the call ends 2 seconds after Lawcheck exits while a child holds its output', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const pid = join(dir, 'child');
    fakeWrites(dir, ['child']);
    bench.script('lawcheck', [
      "const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: ['ignore', 'inherit', 'inherit'] });",
      `writeFileSync(${JSON.stringify(pid)}, String(c.pid));`,
      "process.stdout.write('Lawcheck checks this code\\n');",
      'c.unref();',
    ]);
    const run = await new Session(bench, s).start();
    json(run, started('Lawcheck checks this code'));
    assert.ok(run.ms < 5000, String(run.ms));
    if (platformSkip('the child left behind is ended') === null) assert.ok(await ended(Number(readFileSync(pid, 'utf8').trim())));
  });
});

test('test 164: a long output is fitted', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const body = Array.from({ length: 400 }, (_, i) => `${String(i + 1).padStart(3, '0')} ${'x'.repeat(56)}`);
    const printed = ['lawcheck: ERROR  400 errors', '', ...body, '', 'next: fix a.ts:1'];
    writeFileSync(join(dir, 'long.txt'), printed.join('\n') + '\n');
    bench.script('lawcheck', [`process.stdout.write(readFileSync(${JSON.stringify(join(dir, 'long.txt'))}));`, 'process.exitCode = 2;']);
    const run = await new Session(bench, s).start();
    assert.equal(run.code, 0);
    const text: string = run.json.hookSpecificOutput.additionalContext;
    assert.ok([...text].length <= 9000, String([...text].length));
    const lines = text.split('\n');
    assert.equal(lines[0], printed[0]);
    const more = lines[lines.length - 2]!;
    const k = /^\.\.\. (\d+) more lines? not shown; run the command yourself to see them all$/.exec(more);
    assert.ok(k, more);
    const kept = lines.slice(1, -2);
    assert.deepEqual(kept, printed.slice(1, 1 + kept.length));
    assert.equal(Number(k![1]), printed.length - 2 - kept.length);
    assert.equal(lines[lines.length - 1], 'next: fix a.ts:1');
    const nextOne = printed[1 + kept.length]!;
    assert.ok([...text].length + 1 + [...nextOne].length > 8999, 'the next line would not fit');
  });
});

test('test 1770: a variable named path is not PATH outside Windows, so it hides no lawcheck', async () => {
  const windows = process.platform === 'win32';
  assert.equal(variableOf({ path: 'a', PATH: 'b' }, 'PATH'), windows ? 'a' : 'b');
  if (windows) return;
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    const primed = (await lawcheck(s, ['prime'])).stdout.replace(/\n$/, '');
    json(await startHook('session-start', new Session(bench, s).input(), { path: join(dir, 'nowhere'), ...bench.env() }, { hook: HOOK }).ended, started(primed));
    assert.deepEqual(bench.log(), [{ args: ['prime'], cwd: s }]);
  });
});

test('test 1771: a law.yaml that is a folder is a law, and the hook hands over what prime says of it', async () => {
  await withBench(async (bench, dir) => {
    const s = makeSample(dir);
    rmSync(join(s, '.lawcheck', 'law.yaml'));
    mkdirSync(join(s, '.lawcheck', 'law.yaml'));
    const primed = await lawcheck(s, ['prime']);
    assert.equal(primed.code, 2);
    assert.match(primed.stdout, /law-invalid/);
    json(await new Session(bench, s).start(), started(primed.stdout.replace(/\n$/, '')));
  });
});
