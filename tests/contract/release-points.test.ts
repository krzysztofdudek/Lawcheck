import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { delimiter, dirname, join } from 'node:path';
import { ROOT } from '../harness/sets.ts';
import { startTool, testFolder, waitUntil } from '../harness/tool.ts';
import { staleProblems } from '../release/papers.ts';
import { main, type Given } from '../release/points.ts';
import { compareProjects } from '../release/projects.ts';
import { NAMES, questionHash, type Reviewer } from '../release/reviewers.ts';
import type { StartTool } from '../release/start.ts';
import { distHash, questionOf, readResults, stale, writeResults, type Results } from '../release/results.ts';

function write(dir: string, path: string, text: string): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}

function edit(dir: string, path: string, from: string, to: string): void {
  const text = readFileSync(join(dir, path), 'utf8');
  assert.ok(text.includes(from), `${path} holds no ${from}`);
  writeFileSync(join(dir, path), text.replace(from, to));
}

const VERSION = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;

// Every run of a build goes through the harness. try says on standard error how many calls it makes.
const start: StartTool = (cli, { args, cwd, env }) => startTool(cwd, args, env, { cli, ...(args[0] === 'try' && { stderr: /reviewer call/, outside: [/\.log$/] }) }).ended.then(({ code, stdout, stderr }) => ({ code, stdout, stderr }));
const hashOf = (root: string, reviewer: Reviewer) => questionHash(root, reviewer, start);

// On Windows the guard of a copied build stands in the folder of that build, and it ends only after the list of processes it began, seconds after the run.
function isGone(dir: string): boolean {
  try {
    rmSync(dir, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

// The command makes its folders in the temporary folder, and the harness takes a run only inside the folder of its test.
function ownFolder(): { dir: string; remove(): Promise<void> } {
  const folder = testFolder('lawcheck-points-');
  const names = ['TMPDIR', 'TEMP', 'TMP'] as const;
  const before = names.map((name) => process.env[name]);
  for (const name of names) process.env[name] = folder.dir;
  return {
    dir: folder.dir,
    async remove() {
      for (const [at, name] of names.entries()) {
        if (before[at] === undefined) delete process.env[name];
        else process.env[name] = before[at];
      }
      await waitUntil(() => isGone(folder.dir), 'WINDOWS_KILLED_GRACE_MS');
      folder.remove();
    },
  };
}

const GRAMMARS = join(ROOT, 'dist', 'grammars');

const git = (dir: string, ...args: string[]) => assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: dir }).status, 0, args.join(' '));

// A checkout of its own that holds the build and what the four points read, so a test can change them.
function checkout(dir: string): string {
  cpSync(join(ROOT, 'dist'), join(dir, 'dist'), { recursive: true, filter: (path) => path !== GRAMMARS });
  // The grammars are large and no test changes them, so they are linked, which keeps the harness from reading them after each run.
  symlinkSync(GRAMMARS, join(dir, 'dist', 'grammars'), process.platform === 'win32' ? 'junction' : 'dir');
  for (const path of ['package.json', 'plugin/skills/setup', 'docs/agent-setup.md']) cpSync(join(ROOT, path), join(dir, path), { recursive: true });
  symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  write(dir, 'CHANGELOG.md', `# Changelog\n\n## [${VERSION}]\n\nIt checks.\n`);
  write(dir, 'README.md', 'What it does.\n');
  mkdirSync(join(dir, 'tests', 'release'), { recursive: true });
  return dir;
}

// A program on PATH that answers as a reviewer: fail for the file whose error says nothing, pass for the other. codex asks it for its MCP servers first.
function program(bin: string, name: string, log: string): void {
  const script = join(bin, `${name}.cjs`);
  write(bin, `${name}.cjs`, `let text = '';
process.stdin.on('data', (chunk) => (text += chunk)).on('end', () => {
  if (process.argv[2] === 'mcp') return process.stdout.write('[]');
  require('node:fs').appendFileSync(${JSON.stringify(log)}, ${JSON.stringify(name)} + '\\n');
  process.stdout.write(JSON.stringify(text.includes("Error('failed')") ? { verdict: 'fail', findings: [{ line: 2, message: 'says nothing' }] } : { verdict: 'pass', findings: [] }));
});
`);
  write(bin, name, `#!/usr/bin/env node\nrequire(${JSON.stringify(script)});\n`);
  chmodSync(join(bin, name), 0o755);
  if (process.platform === 'win32') write(bin, `${name}.cmd`, `@"${process.execPath}" "${script}" %*\r\n`);
}

interface Scene {
  given: Given;
  said: string[];
  asked: () => string[];
}

// Stand-ins for both programs; the services are reached at an address that answers nothing, unless a test gives one.
function scene(dir: string): Scene {
  const root = checkout(join(dir, 'root'));
  const bin = join(dir, 'bin');
  const log = join(dir, 'asked.log');
  write(dir, 'asked.log', '');
  mkdirSync(bin, { recursive: true });
  for (const name of ['claude', 'codex']) program(bin, name, log);
  const said: string[] = [];
  const env = { PATH: [bin, dirname(process.execPath), process.env.PATH].join(delimiter), HOME: dir, USERPROFILE: dir, SystemRoot: process.env.SystemRoot };
  return { given: { root, env, start, say: (line) => void said.push(line) }, said, asked: () => readFileSync(log, 'utf8').split('\n').filter((line) => line !== '') };
}

test('test 2390: a changed word of the question makes the entry of the reviewers stale, and moving a file of the code does not', async () => {
  const folder = ownFolder();
  try {
    const root = checkout(join(folder.dir, 'root'));
    const before = [await hashOf(root, 'claude-code'), await hashOf(root, 'openai')];
    mkdirSync(join(root, 'dist', 'core', 'review', 'asked'));
    renameSync(join(root, 'dist', 'core', 'review', 'prompt.js'), join(root, 'dist', 'core', 'review', 'asked', 'prompt.js'));
    edit(root, 'dist/core/review/asked/prompt.js', "'../text/lines.js'", "'../../text/lines.js'");
    edit(root, 'dist/core/review/asked/prompt.js', "'../waivers/waivers.js'", "'../../waivers/waivers.js'");
    write(root, 'dist/core/review/prompt.js', "export * from './asked/prompt.js';\n");
    assert.deepEqual([await hashOf(root, 'claude-code'), await hashOf(root, 'openai')], before);
  } finally {
    await folder.remove();
  }
});

test('test 2397: a changed word of the question, argument of the program or header of the request makes the entry of that reviewer stale', async () => {
  const folder = ownFolder();
  try {
    const root = checkout(join(folder.dir, 'root'));
    const before = [await hashOf(root, 'claude-code'), await hashOf(root, 'openai')];
    edit(root, 'dist/core/review/prompt.js', 'You judge whether', 'You decide whether');
    assert.notEqual(await hashOf(root, 'claude-code'), before[0]);
    assert.notEqual(await hashOf(root, 'openai'), before[1]);
    edit(root, 'dist/core/review/prompt.js', 'You decide whether', 'You judge whether');
    edit(root, 'dist/adapters/providers/claude-code.js', "'--disable-slash-commands',", "'--disable-slash-commands', '--quiet',");
    assert.notEqual(await hashOf(root, 'claude-code'), before[0]);
    assert.equal(await hashOf(root, 'openai'), before[1]);
    edit(root, 'dist/adapters/providers/openai-compatible.js', '`Bearer ${key}`', '`Token ${key}`');
    assert.notEqual(await hashOf(root, 'openai'), before[1]);
  } finally {
    await folder.remove();
  }
});

test('test 2391: a changed build makes the projects stale, a changed skill the setup and a changed page the texts, and papers names each', async () => {
  const folder = ownFolder();
  try {
    const { given } = scene(folder.dir);
    const { root } = given;
    assert.equal(await main(['setup', 'green'], given), 0);
    git(root, 'init', '-q');
    git(root, 'add', 'README.md');
    assert.equal(await main(['texts', 'green', '--page', 'README.md'], given), 0);
    writeResults(root, { ...readResults(root), projects: { version: VERSION, result: 'green', hash: 'old', repositories: 1, differing: 0, findings: 0 } });
    assert.deepEqual(await staleProblems(root, start), ["the owner's projects: dist/ changed since it was checked"]);
    const fresh = readResults(root).projects!;
    writeResults(root, { ...readResults(root), projects: { ...fresh, hash: distHash(root) } });
    assert.deepEqual(await staleProblems(root, start), []);
    write(root, 'dist/added.js', '');
    write(root, 'plugin/skills/setup/SKILL.md', 'Another skill.\n');
    write(root, 'README.md', 'What it does now.\n');
    assert.deepEqual(await staleProblems(root, start), [
      "the owner's projects: dist/ changed since it was checked",
      'the setup helper: plugin/skills/setup or docs/agent-setup.md changed since it was checked',
      'the texts: a page that was read changed since it was checked',
    ]);
  } finally {
    await folder.remove();
  }
});

// The variables of the four services, each at the one stand-in address.
function services(url: string): Record<string, string> {
  const names = ['OLLAMA', 'ANTHROPIC', 'OPENAI', 'OPENAI_COMPATIBLE'];
  return Object.fromEntries(names.flatMap((name) => [[`LAWCHECK_RELEASE_${name}_ENDPOINT`, url], [`LAWCHECK_RELEASE_${name}_MODEL`, 'private-model'], [`LAWCHECK_RELEASE_${name}_KEY`, 'private-key']]));
}

// The folders of PATH that hold neither program, so no real one is ever asked.
const withoutPrograms = (): string => (process.env.PATH ?? '').split(delimiter).filter((folder) => !['claude', 'codex'].some((name) => ['', '.cmd', '.exe'].some((end) => existsSync(join(folder, name + end))))).join(delimiter);

async function service(calls: string[]): Promise<{ url: string; close: () => void }> {
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      calls.push(request.url!);
      const answer = JSON.stringify(body.includes("Error('failed')") ? { verdict: 'fail', findings: [{ line: 2, message: 'says nothing' }] } : { verdict: 'pass', findings: [] });
      response.end(JSON.stringify({ content: [{ type: 'text', text: answer }], choices: [{ message: { content: answer } }], message: { content: answer } }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => void server.close() };
}

test('test 2392: run asks each service that is set up two questions, keeps no address, key or model, and asks none again while nothing changed', async () => {
  const folder = ownFolder();
  const calls: string[] = [];
  const { url, close } = await service(calls);
  try {
    const { given, said } = scene(folder.dir);
    Object.assign(given.env, services(url), { PATH: withoutPrograms() });
    await main(['run'], given);
    assert.equal(calls.length, 8, said.join('\n'));
    const written = readResults(given.root).reviewers!;
    assert.deepEqual([written.result, Object.keys(written.asked)], ['red', NAMES.slice(2)]);
    const text = readFileSync(join(given.root, 'tests', 'release', 'results.json'), 'utf8');
    assert.doesNotMatch(text, /127\.0\.0\.1|private-|lawcheck-points-/);
    await main(['run'], given);
    assert.equal(calls.length, 8);
  } finally {
    close();
    await folder.remove();
  }
});

test('test 2419: the reviewers are green once all six answered both questions rightly, and then run asks none of them', async () => {
  const folder = ownFolder();
  try {
    const { given, said, asked } = scene(folder.dir);
    const held: NonNullable<Results['reviewers']>['asked'] = {};
    for (const name of NAMES) held[name] = { hash: await questionOf(given.root, name, start), good: 'pass', bad: 'fail' };
    writeResults(given.root, { reviewers: { version: VERSION, result: 'red', asked: held } });
    await main(['run'], given);
    assert.equal(readResults(given.root).reviewers!.result, 'green', said.join('\n'));
    assert.ok(said.includes('reviewers: holds'), said.join('\n'));
    assert.equal(asked().length, 0);
  } finally {
    await folder.remove();
  }
});

test('test 2398: --again asks a reviewer whose question did not change, and keeps the answer of one that cannot be asked now', async () => {
  const folder = ownFolder();
  try {
    const { given, asked } = scene(folder.dir);
    await main(['run'], given);
    await main(['run'], given);
    assert.equal(asked().length, 4);
    await main(['run', '--again'], given);
    assert.equal(asked().length, 8);
    const before = readResults(given.root).reviewers!.asked;
    await main(['run', '--again'], { ...given, env: { ...given.env, PATH: '' } });
    assert.equal(asked().length, 8);
    assert.deepEqual(readResults(given.root).reviewers!.asked, before);
  } finally {
    await folder.remove();
  }
});

test('test 2393: a reviewer that is not set up or answers the bad file with a pass leaves the reviewers red', async () => {
  const folder = ownFolder();
  try {
    const { given, said } = scene(folder.dir);
    write(folder.dir, 'bin/claude.cjs', "process.stdin.resume().on('end', () => process.stdout.write('{\"verdict\":\"pass\",\"findings\":[]}'));\n");
    assert.equal(await main(['run'], given), 1);
    assert.ok(said.includes('claude-code: pass to the good file, pass to the bad one'), said.join('\n'));
    assert.ok(said.some((line) => line.startsWith('anthropic: not asked, set LAWCHECK_RELEASE_ANTHROPIC_ENDPOINT, ')), said.join('\n'));
    assert.equal(readResults(given.root).reviewers!.result, 'red');
    const problems = await staleProblems(given.root, start);
    assert.ok(problems.includes('the real reviewers: claude-code answered pass to the good file and pass to the bad one'), problems.join('\n'));
    assert.ok(problems.includes('the real reviewers: anthropic was not asked'), problems.join('\n'));
  } finally {
    await folder.remove();
  }
});

// A repository whose law has one finding, so that a build which words it another way differs.
function repository(dir: string): string {
  write(dir, '.lawcheck/law.yaml', 'lawcheck: 0.1.0\n\nrules:\n  r:\n    why: w\n\ntypes:\n  source:\n    about: a\n    paths: ["src/**"]\n    rules: [r]\n');
  write(dir, '.lawcheck/rules/r.mjs', 'export function check() { return []; }\n');
  write(dir, 'src/a.ts', '// lawcheck-waive r\nexport const a = 1;\n');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'one');
  return dir;
}

test('test 2394: the released version and the build run on each repository, and what is kept counts them and names none', async () => {
  const folder = ownFolder();
  try {
    const { given, said } = scene(folder.dir);
    const old = checkout(join(folder.dir, 'old'));
    const released = () => ({ name: 'old', version: VERSION, content: '', start: [process.execPath, join(old, 'dist', 'bin.cjs')] });
    const repositories = ['secret-one', 'secret-two'].map((name) => repository(join(folder.dir, name)));
    const compared = () => compareProjects({ root: given.root, repositories, released, allowed: undefined, env: { ...given.env, PATH: process.env.PATH }, start, say: given.say });
    assert.deepEqual(await compared(), { result: 'green', repositories: 2, differing: 0, findings: 2 }, said.join('\n'));
    edit(given.root, 'dist/core/waivers/waivers.js', 'gives no reason', 'has no reason');
    assert.deepEqual(await compared(), { result: 'red', repositories: 2, differing: 2, findings: 2 }, said.join('\n'));
  } finally {
    await folder.remove();
  }
});

test('test 2395: without a word the command says what to repeat and why, writes nothing, and run carries what still holds to the new version', async () => {
  const folder = ownFolder();
  try {
    const { given, said, asked } = scene(folder.dir);
    assert.equal(await main([], given), 1);
    assert.deepEqual(said.map((line) => line.split(', because ')[1]), Array(4).fill('it was never written down'));
    assert.deepEqual(readResults(given.root), {});
    await main(['setup', 'green'], given);
    edit(given.root, 'package.json', `"version": "${VERSION}"`, '"version": "9.9.9"');
    said.length = 0;
    await main([], given);
    assert.match(said.join('\n'), /^setup: repeat .*its result is of \S+; run carries it to 9\.9\.9/m);
    assert.equal(asked().length, 0);
    await main(['run'], { ...given, env: { PATH: '' } });
    assert.equal((readResults(given.root) as Results).setup!.version, '9.9.9');
    write(given.root, 'docs/agent-setup.md', 'Other words.\n');
    assert.deepEqual((await stale(given.root, start)).setup, ['plugin/skills/setup or docs/agent-setup.md changed since it was checked']);
  } finally {
    await folder.remove();
  }
});

test('test 2396: a word of a person is refused, and so is a page that git does not hold or that is not named from the root', async () => {
  const folder = ownFolder();
  try {
    const { given } = scene(folder.dir);
    const { root } = given;
    git(root, 'init', '-q');
    git(root, 'add', 'README.md');
    write(root, 'private.md', 'Not for the repository.\n');
    await assert.rejects(main(['setup', 'green', '--note', 'a word'], given), /note/);
    await assert.rejects(main(['setup', 'fine'], given), /the result is green or red/);
    await assert.rejects(main(['texts', 'green'], given), /each page that was read/);
    for (const page of ['private.md', '../old.cjs', join(root, 'README.md'), 'gone.md']) await assert.rejects(main(['texts', 'green', '--page', page], given), /git holds no page/);
    assert.deepEqual(readResults(root), {});
  } finally {
    await folder.remove();
  }
});

test('test 2484: the stand-ins refuse a temperature the services refuse and a switch codex refuses, so a build that sends one cannot be asked', async () => {
  const folder = ownFolder();
  try {
    const root = checkout(join(folder.dir, 'root'));
    edit(root, 'dist/core/settings/settings.js', '    model: null,', '    model: null,\n    temperature: 0,');
    for (const [reviewer, said] of [['anthropic', 'temperature is deprecated for this model'], ['openai', "'temperature' does not support 0"], ['openai-compatible', "'temperature' does not support 0"]] as const) {
      await assert.rejects(hashOf(root, reviewer), (error: Error) => error.message.includes(`the build cannot ask a stand-in for ${reviewer}`) && error.message.includes(said));
    }
    await hashOf(root, 'ollama');
    edit(root, 'dist/adapters/providers/codex.js', "'--json', '--disable', 'plugins'", "'--json'");
    await assert.rejects(hashOf(root, 'codex'), /the build cannot ask a stand-in for codex: .*mcp_servers\.of-a-plugin/);
  } finally {
    await folder.remove();
  }
});
