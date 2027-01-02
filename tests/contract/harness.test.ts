import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync as existsSyncOf } from 'node:fs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { outputProblem } from '../harness/invariants.ts';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { withoutTypeStrippingWarning, expectBroken, fakeWrites, platformSkip, ROOT, startHook, startTool } from '../harness/tool.ts';
import { gitChanges, gitState } from '../harness/state.ts';
import { GIT_ENV } from '../acceptance/helpers.ts';
import type { Expect } from '../harness/tool.ts';
import { ENV, fake, inTemp, repository } from './harness-bench.ts';
import { looked } from '../harness/time.ts';

function start(dir: string, body: string, args: string[] = ['check'], { expect = {}, cwd = dir }: { expect?: Expect; cwd?: string } = {}) {
  return startTool(cwd, args, ENV, { ...expect, cli: fake(dir, body) });
}

function tool(dir: string, body: string, args: string[] = ['check'], { expect = {}, cwd = dir }: { expect?: Expect; cwd?: string } = {}) {
  return start(dir, body, args, { expect, cwd }).ended;
}

const printed = (document: object) => `process.stdout.write(JSON.stringify(${JSON.stringify(document)}, null, 2) + '\\n');`;

const PASS_DOC = {
  schema: 'lawcheck-check/0',
  result: 'pass',
  scope: { mode: 'change', base: 'main', files: 0, law_changed: false, law: null },
  summary: { errors: 0, warnings: 0, debt: 0, not_read: 0, waivers: 0, unresolved: 0 },
  findings: [],
  waivers: [],
  unresolved: [],
  reviews: { missing: 0, calls_made: 0, passes_recorded: 0 },
  next: null,
};

const ERROR_DOC = { schema: 'lawcheck-error/1', result: 'error', errors: [{ code: 'usage', file: null, line: null, message: 'm', why: 'w' }], findings: [], next: { command: null, text: 't' } };

test('question 95: harness: a run that keeps every invariant passes, and its outputs reach the test', async () => {
  await inTemp(async (dir) => {
    const repo = repository(dir);
    const run = await tool(dir, "process.stdout.write('lawcheck: PASS  nothing changed against main\\n');", ['check'], { cwd: repo });
    assert.deepEqual([run.code, run.signal, run.stdout, run.stderr], [0, null, 'lawcheck: PASS  nothing changed against main\n', '']);
    const json = await tool(dir, printed(PASS_DOC), ['check', '--json']);
    assert.equal(json.json.result, 'pass');
  });
});

test('harness-1: an exit code outside 0, 1 and 2, or a death by signal, fails the run', async () => {
  await inTemp(async (dir) => {
    const three = await expectBroken('harness-1', () => tool(dir, 'process.exit(3);'));
    assert.match(three.message, /exit code 3/);
    if (platformSkip('a death by a signal nobody sent') !== null) return;
    const killed = await expectBroken('harness-1', () => tool(dir, "process.kill(process.pid, 'SIGKILL');"));
    assert.match(killed.message, /died by SIGKILL/);
  });
});

test('harness-1: a signal the test sends ends the run as docs/codes.md says (stopped, exit 2) and as decision 56 says (a hook, exit 0), and SIGKILL alone may end it by the signal', async () => {
  if (platformSkip('the answer to a caught signal') !== null) return;
  await inTemp(async (dir) => {
    const ready = "process.stdout.write('ready\\n'); setInterval(() => {}, 1000);";
    const answers = "process.on('SIGTERM', () => { process.stdout.write('lawcheck: ERROR  1 error\\n\\nerror[internal]  stopped by SIGTERM\\n\\nnext: run lawcheck check again, and report the error if it stays\\n'); process.exit(2); }); " + ready;
    const caught = start(dir, answers);
    await caught.output(/ready\n/, 'stdout');
    caught.kill('SIGTERM');
    assert.equal((await caught.ended).code, 2);
    const dies = start(dir, ready);
    await dies.output(/ready\n/, 'stdout');
    dies.kill('SIGTERM');
    assert.match((await expectBroken('harness-1', () => dies.ended)).message, /died by SIGTERM/);
    const zero = start(dir, "process.on('SIGINT', () => process.exit(0)); " + ready);
    await zero.output(/ready\n/, 'stdout');
    zero.kill('SIGINT');
    assert.match((await expectBroken('harness-1', () => zero.ended)).message, /exited with 0/);
    const hard = start(dir, ready);
    await hard.output(/ready\n/, 'stdout');
    hard.kill('SIGKILL');
    assert.equal((await hard.ended).signal, 'SIGKILL');
  });
});

const FORBIDDEN: [number, number][] = [
  [0x00, 0x09],
  [0x0b, 0x1f],
  [0x7f, 0x9f],
  [0x2028, 0x2029],
  [0x202a, 0x202e],
  [0x2066, 0x2069],
  [0x200b, 0x200b],
  [0x200e, 0x200f],
  [0x2060, 0x2064],
  [0x206a, 0x206f],
  [0xfeff, 0xfeff],
  [0xfff9, 0xfffb],
  [0xe0001, 0xe0001],
  [0xe0020, 0xe007f],
];

// The joiners U+200C and U+200D are format characters that scripts and emoji sequences need, so they are allowed.
const ALLOWED = [0x0a, 0x20, 0x7e, 0xa0, 0x200c, 0x200d, 0x2027, 0x202f, 0x2065, 0x2070];

test('harness-2: every forbidden code point fails the output, and its allowed neighbours do not', () => {
  const hex = (c: number) => `U+${c.toString(16).toUpperCase().padStart(4, '0')}`;
  for (const [first, last] of FORBIDDEN) {
    for (let c = first; c <= last; c++) assert.match(outputProblem(`lawcheck: PASS\na${String.fromCodePoint(c)}b\n`) ?? '', new RegExp(hex(c).replace('+', '\\+')), hex(c));
  }
  for (const c of ALLOWED) assert.equal(outputProblem(`lawcheck: PASS\na${String.fromCodePoint(c)}b\n`), null, hex(c));
  // The escapes of docs/codes.md: every format character (Unicode category Cf) but the two joiners.
  for (let c = 0; c <= 0xffff; c++) {
    if (c >= 0xd800 && c <= 0xdfff) continue;
    const char = String.fromCodePoint(c);
    if (/\p{Cf}/u.test(char) && c !== 0x200c && c !== 0x200d) assert.notEqual(outputProblem(`lawcheck: PASS\na${char}b\n`), null, hex(c));
  }
  for (const forged of ['::error file=a.ts::forged', '::warning::x', '##[error]forged', '##vso[task.complete result=Succeeded]', '  ::error::after spaces', 'a line with ##vso[task.complete] inside']) assert.match(outputProblem(`lawcheck: PASS\n${forged}\n`) ?? '', /CI command/, forged);
  assert.equal(outputProblem('lawcheck: PASS  1 changed file (against main)\n  why:  a reason: with :: inside\n #[x]\n'), null);
});

test('harness-2: the check runs on standard output and on standard error', async () => {
  await inTemp(async (dir) => {
    await expectBroken('harness-2', () => tool(dir, "process.stdout.write('src/a.ts:1  error[x]  a\\r::error::forged\\n'); process.exitCode = 1;"));
    await expectBroken('harness-2', () => tool(dir, "process.stderr.write('\\u000bcleared\\n');", ['check'], { expect: { stderr: /cleared/ } }));
  });
});

test('harness-3: --json output is exactly one valid document, its counts agree with its lists, and its exit code agrees', async () => {
  await inTemp(async (dir) => {
    const invalid = await expectBroken('harness-3', () => tool(dir, printed({ schema: 'lawcheck-check/0', result: 'pass' }), ['check', '--json']));
    assert.match(invalid.message, /breaks lawcheck-check\/0/);
    const disagrees = await expectBroken('harness-3', () => tool(dir, printed(PASS_DOC) + ' process.exitCode = 1;', ['check', '--json']));
    assert.match(disagrees.message, /exit 1/);
    await expectBroken('harness-3', () => tool(dir, `${printed(PASS_DOC)} ${printed(PASS_DOC)}`, ['check', '--json']));
    await expectBroken('harness-3', () => tool(dir, printed({ result: 'pass', ...PASS_DOC }).replace('"result":"pass",', ''), ['check', '--json']));
    const compact = await expectBroken('harness-3', () => tool(dir, `process.stdout.write(JSON.stringify(${JSON.stringify(PASS_DOC)}) + '\\n');`, ['check', '--json']));
    assert.match(compact.message, /not exactly JSON\.stringify/);
    await expectBroken('harness-3', () => tool(dir, `process.stdout.write('\\n'); ${printed(PASS_DOC)}`, ['check', '--json']));
    await expectBroken('harness-3', () => tool(dir, `${printed(PASS_DOC)} process.stdout.write('\\n');`, ['check', '--json']));
    const counts = await expectBroken('harness-3', () => tool(dir, printed({ ...PASS_DOC, summary: { ...PASS_DOC.summary, debt: 1 } }), ['check', '--json']));
    assert.match(counts.message, /summary\.debt is 1, the lists hold 0/);
    const unknown = await expectBroken('harness-3', () => tool(dir, printed({ schema: 'lawcheck-nothing/9' }), ['check', '--json']));
    assert.match(unknown.message, /no schema file/);
    assert.equal((await tool(dir, printed(ERROR_DOC) + ' process.exitCode = 2;', ['check', '--json'])).code, 2);
  });
});

test('harness-4: anything on standard error fails the run unless the test says what it expects', async () => {
  await inTemp(async (dir) => {
    await expectBroken('harness-4', () => tool(dir, "process.stderr.write('noise\\n');"));
    await expectBroken('harness-4', () => tool(dir, "process.stderr.write('noise\\n');", ['check'], { expect: { stderr: 'other\n' } }));
    assert.equal((await tool(dir, "process.stderr.write('noise\\n');", ['check'], { expect: { stderr: 'noise\n' } })).stderr, 'noise\n');
    assert.equal((await tool(dir, "process.stderr.write('lawcheck: 2 reviewer calls to claude-code\\n');", ['check', '--review'])).code, 0);
    await expectBroken('harness-4', () => tool(dir, "process.stderr.write('lawcheck: 2 reviewer calls to claude-code\\n');", ['check']));
  });
});

test('harness-5: the code internal fails the run unless the test names it', async () => {
  await inTemp(async (dir) => {
    const text = "process.stdout.write('lawcheck: ERROR  1 error\\n\\nerror[internal]  boom\\n\\nnext: report it\\n'); process.exitCode = 2;";
    await expectBroken('harness-5', () => tool(dir, text));
    assert.equal((await tool(dir, text, ['check'], { expect: { internal: true } })).code, 2);
    const json = printed({ ...ERROR_DOC, errors: [{ ...ERROR_DOC.errors[0], code: 'internal' }] }) + ' process.exitCode = 2;';
    await expectBroken('harness-5', () => tool(dir, json, ['check', '--json']));
  });
});

test('harness-6: a run past its budget fails, and a budget names a time of tests/numbers.ts', async () => {
  await inTemp(async (dir) => {
    const slow = await expectBroken('harness-6', () => tool(dir, 'setTimeout(() => {}, 60000);', ['check'], { expect: { budget: 'LEFTOVER_GRACE_MS' } }));
    assert.match(slow.message, /within its budget of 2000 ms/);
    assert.throws(() => start(dir, 'process.exit(0);', ['check'], { expect: { budget: '500' } }), /a budget names a time of tests\/numbers\.ts/);
    assert.throws(() => start(dir, 'process.exit(0);', ['check'], { expect: { budget: 'CASES_PURE' } }), /a budget names a time of tests\/numbers\.ts/);
  });
});

test('test 1906: a run that gives its whole answer and does not end is told apart from one that has not finished, with what its threads wait for on Linux', async () => {
  await inTemp(async (dir) => {
    const over = (body: string) => expectBroken('harness-6', () => tool(dir, `${body} setTimeout(() => {}, 60000);`, ['check', '--json'], { expect: { budget: 'LEFTOVER_GRACE_MS' } }));
    const hung = (await over(printed(PASS_DOC))).message;
    assert.match(hung, /did not end within its budget of 2000 ms; it last printed \d+ ms after its start, and standard output holds a whole JSON document: it gave its answer and hung/);
    if (process.platform === 'linux') assert.match(hung, /; its threads waited in: .*\d x \S*V8Worker/);
    const cut = (await over("process.stdout.write('{\\n  \"schema\"');")).message;
    assert.match(cut, /; it last printed \d+ ms after its start/);
    assert.doesNotMatch(cut, /whole JSON document/);
    assert.match((await over('')).message, /; it had printed nothing/);
  });
});

test('harness-6: a process the run leaves alive fails it, however quickly it left', async () => {
  if (platformSkip('a process left alive') !== null) return;
  await inTemp(async (dir) => {
    const setsid = await expectBroken('harness-6', () => tool(dir, "spawn('sleep', ['25'], { detached: true, stdio: 'ignore', cwd: '/' }).unref(); process.exit(0);"));
    assert.match(setsid.message, /alive .* after the run ended: \d+ \(sleep 25\)/);
    const late = await expectBroken('harness-6', () => tool(dir, "const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', detached: true }); c.unref(); setTimeout(() => process.exit(0), 300);"));
    assert.match(late.message, /alive .* after the run ended/);
  });
});

test('harness-7: a change of git state fails the run, except the files its command writes by contract', async () => {
  await inTemp(async (dir) => {
    const repo = repository(dir);
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env: ENV, stdio: 'ignore' });
    assert.match((await expectBroken('harness-7', () => tool(dir, "writeFileSync('a.txt', 'b\\n');", ['check'], { cwd: repo }))).message, /changed a\.txt/);
    git('checkout', '-q', '--', 'a.txt');
    await expectBroken('harness-7', () => tool(dir, "writeFileSync('new.txt', 'n\\n');", ['check'], { cwd: repo }));
    git('clean', '-fdxq');
    assert.match((await expectBroken('harness-7', () => tool(dir, "execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'x']);", ['check'], { cwd: repo }))).message, /\.git\/refs\/heads\/main/);
    git('reset', '-q', '--hard', 'HEAD~1');
    assert.match((await expectBroken('harness-7', () => tool(dir, "execFileSync('git', ['branch', 'other']);", ['check'], { cwd: repo }))).message, /\.git\/refs\/heads\/other/);
    git('branch', '-D', 'other');
    assert.match((await expectBroken('harness-7', () => tool(dir, "writeFileSync('b.txt', 'b\\n'); execFileSync('git', ['add', 'b.txt']);", ['check'], { expect: { writes: ['b.txt'] }, cwd: repo }))).message, /\.git\/index/);
    git('rm', '-q', '--cached', 'b.txt');
    git('clean', '-fdxq');
    assert.match((await expectBroken('harness-7', () => tool(dir, "writeFileSync('.git/hooks/pre-commit', 'exit 0\\n');", ['check'], { cwd: repo }))).message, /\.git\/hooks/);
    git('clean', '-fdxq');
    execFileSync(process.execPath, ['-e', "require('fs').rmSync('.git/hooks/pre-commit')"], { cwd: repo });
    assert.match((await expectBroken('harness-7', () => tool(dir, "appendFileSync('.git/info/exclude', 'x\\n');", ['check'], { cwd: repo }))).message, /\.git\/info\/exclude/);
    const init = "mkdirSync('.lawcheck'); writeFileSync('.lawcheck/law.yaml', 'lawcheck: 0.1.0\\n'); writeFileSync('.lawcheck/.gitignore', '.local/\\n');";
    assert.equal((await tool(dir, init, ['init'], { expect: {}, cwd: repo })).code, 0);
    await expectBroken('harness-7', () => tool(dir, "mkdirSync('x/.lawcheck', { recursive: true }); writeFileSync('x/.lawcheck/law.yaml', 'lawcheck: 0.1.0\\n');", ['init'], { expect: {}, cwd: repo }));
    git('clean', '-fdq', 'x');
    await expectBroken('harness-7', () => tool(dir, "writeFileSync('.lawcheck/verdicts', 'x\\n');", ['check'], { cwd: repo }));
    const review = "mkdirSync('.lawcheck/.local/failures', { recursive: true }); writeFileSync('.lawcheck/verdicts', 'y\\n'); writeFileSync('.lawcheck/.local/.gitignore', '*\\n'); writeFileSync('.lawcheck/.local/failures/028d0c1eb1d0c7e8d19fe76964e47afd.json', '{}');";
    assert.equal((await tool(dir, review, ['check', '--review'], { expect: {}, cwd: repo })).code, 0);
    await expectBroken('harness-7', () => tool(dir, "writeFileSync('.lawcheck/.local/other.txt', 'x');", ['check', '--review'], { expect: {}, cwd: repo }));
    assert.equal((await tool(dir, "writeFileSync('c.txt', 'c\\n');", ['check'], { expect: { writes: ['c.txt'] }, cwd: repo })).code, 0);
  });
});

test('harness-8: a run may change nothing outside its repository: not its temporary directory, its home or the test folder', async () => {
  await inTemp(async (dir) => {
    const repo = repository(dir);
    assert.match((await expectBroken('harness-8', () => tool(dir, "writeFileSync(join(process.env.TMPDIR, 'lawcheck-left'), 'x');"))).message, /left lawcheck-left/);
    assert.match((await expectBroken('harness-8', () => tool(dir, "mkdirSync(join(process.env.HOME, '.config'), { recursive: true }); writeFileSync(join(process.env.HOME, '.config', 'x'), 'x');"))).message, /\.config\/x in its home folder/);
    assert.match((await expectBroken('harness-8', () => tool(dir, "writeFileSync('../beside.txt', 'x');", ['check'], { cwd: repo }))).message, /beside\.txt/);
    fakeWrites(dir, ['record.json']);
    assert.equal((await tool(dir, "writeFileSync('../record.json', 'x');", ['check'], { cwd: repo })).code, 0);
  });
});

test('harness-8: a file written beside a repository that lies below the test folder is outside the repository, and a changed mode alone is a change', async () => {
  await inTemp(async (dir) => {
    mkdirSync(join(dir, 'a'));
    const repo = repository(join(dir, 'a'));
    assert.match((await expectBroken('harness-8', () => tool(dir, "writeFileSync('../other.txt', 'x');", ['check'], { cwd: repo }))).message, /a\/other\.txt/);
    rmSync(join(dir, 'a', 'other.txt'));
    const kept = join(dir, 'mode.txt');
    writeFileSync(kept, 'x\n');
    process.getBuiltinModule('node:fs').chmodSync(kept, 0o644);
    assert.match((await expectBroken('harness-8', () => tool(dir, "process.getBuiltinModule('node:fs').chmodSync('../../mode.txt', 0o444);", ['check'], { cwd: repo }))).message, /mode\.txt/);
  });
});

test('harness-1: a hook the test stops exits 0 and prints nothing, as question 56 says', async () => {
  if (platformSkip('the answer of a stopped hook') !== null) return;
  await inTemp(async (dir) => {
    const ready = "process.stdout.write(''); process.stderr.write(''); setInterval(() => {}, 1000); writeFileSync(join(process.env.CLAUDE_PLUGIN_DATA, 'ready'), '');";
    const env = { ...ENV, CLAUDE_PLUGIN_DATA: join(dir, 'data') };
    mkdirSync(join(dir, 'data'));
    fakeWrites(dir, ['data/']);
    const stopHook = async (body: string) => {
      const running = startHook('session-start', JSON.stringify({ cwd: dir }), env, { hook: fake(dir, body) });
      await (await import('../harness/tool.ts')).waitUntil(() => existsSyncOf(join(dir, 'data', 'ready')), 'FAKE_STARTED_MS');
      rmSync(join(dir, 'data', 'ready'));
      running.kill('SIGTERM');
      return running.ended;
    };
    assert.equal((await stopHook("process.on('SIGTERM', () => process.exit(0)); " + ready)).code, 0);
    const prints = await expectBroken('harness-1', () => stopHook("process.on('SIGTERM', () => { process.stdout.write('{}'); process.exit(0); }); " + ready));
    assert.match(prints.message, /decision 56/);
    const fails = await expectBroken('harness-1', () => stopHook("process.on('SIGTERM', () => process.exit(1)); " + ready));
    assert.match(fails.message, /decision 56/);
  });
});

test('harness-2: output that is not valid UTF-8 fails the run', async () => {
  await inTemp(async (dir) => {
    const lone = await expectBroken('harness-2', () => tool(dir, "process.stdout.write(Buffer.from([0x61, 0x9b, 0x0a]));"));
    assert.match(lone.message, /standard output is not valid UTF-8/);
    await expectBroken('harness-2', () => tool(dir, "process.stderr.write(Buffer.from([0xc3]));", ['check'], { expect: { stderr: /./ } }));
    assert.equal((await tool(dir, "process.stdout.write(Buffer.from('żółw\\n'));")).stdout, 'żółw\n');
  });
});

test('harness-8: the test folder is checked whole: a file named like a run folder, and a run in a folder that is no test folder', async () => {
  await inTemp(async (dir) => {
    assert.match((await expectBroken('harness-8', () => tool(dir, "writeFileSync('.run-evil', 'x');"))).message, /\.run-evil/);
    assert.throws(() => start(dir, 'process.exit(0);', ['check'], { expect: {}, cwd: tmpdir() }), /no folder of this test/);
  });
});

test('harness-7: an empty folder in the repository and every file of .git but its objects, logs and index count', async () => {
  await inTemp(async (dir) => {
    const repo = repository(dir);
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env: ENV, stdio: 'ignore' });
    assert.match((await expectBroken('harness-7', () => tool(dir, "mkdirSync('empty');", ['check'], { cwd: repo }))).message, /changed empty\//);
    execFileSync(process.execPath, ['-e', "require('fs').rmdirSync('empty')"], { cwd: repo });
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, env: ENV, encoding: 'utf8' }).trim();
    for (const file of ['shallow', 'info/attributes', 'description', 'ORIG_HEAD', 'config.worktree', 'FETCH_HEAD']) {
      const broken = await expectBroken('harness-7', () => tool(dir, `mkdirSync('.git/info', { recursive: true }); writeFileSync('.git/${file}', '${head}\\n');`, ['check'], { cwd: repo }));
      assert.ok(broken.message.includes(`.git/${file}`), broken.message);
      execFileSync(process.execPath, ['-e', `require('fs').rmSync('.git/${file}', { force: true })`], { cwd: repo });
    }
    assert.equal((await tool(dir, "writeFileSync('.git/objects/stray', 'x');", ['check'], { cwd: repo })).code, 0);
    assert.match((await expectBroken('harness-7', () => tool(dir, "writeFileSync('.git/HEAD', 'nonsense\\n');", ['check'], { cwd: repo }))).message, /\.git\/HEAD/);
    writeFileSync(join(repo, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    git('status');
  });
});

test('harness-7: a commit a test makes through GIT_ENV starts no automatic maintenance of git, so no repack in the background changes .git while the next run is compared', async () => {
  await inTemp(async (dir) => {
    const repo = join(dir, 'repo');
    mkdirSync(repo);
    const plant = (...args: string[]) => execFileSync('git', ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0', ...args], { cwd: repo, env: GIT_ENV, stdio: 'ignore' });
    plant('init', '-q', '-b', 'main');
    for (const name of ['a', 'b', 'c']) {
      writeFileSync(join(repo, `${name}.txt`), `${name}\n`);
      plant('add', '-A');
      plant('commit', '-q', '-m', name);
      plant('repack', '-q');
    }
    const trace = join(dir, 'trace.json');
    execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'd'], { cwd: repo, env: { ...GIT_ENV, GIT_TRACE2_EVENT: trace }, stdio: 'ignore' });
    const before = gitState(repo);
    const started = readFileSync(trace, 'utf8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as { event: string; argv?: string[] });
    const upkeep = started.filter((e) => e.event === 'child_start' && (e.argv ?? []).some((word) => word === 'maintenance' || word === 'gc'));
    assert.deepEqual(upkeep.map((e) => e.argv!.join(' ')), []);
    // git writes an atexit event for each of its processes into the same trace, also for one it left in the background.
    const events = (name: string) => readFileSync(trace, 'utf8').split('\n').flatMap((line) => (line.includes(`"event":"${name}"`) && line.endsWith('}') ? [(JSON.parse(line) as { sid: string }).sid] : []));
    assert.ok(await looked(() => events('atexit').length >= events('start').length, 2_000), 'a process of git is still running');
    assert.deepEqual(gitChanges(before, gitState(repo)).parts, []);
  });
});

test('harness-7: a push through GIT_ENV to a bare origin starts no automatic maintenance of git there, so no lock appears in the origin while the next run is compared', async () => {
  await inTemp(async (dir) => {
    const repo = join(dir, 'repo');
    mkdirSync(repo);
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env: GIT_ENV, stdio: 'ignore' });
    git('init', '-q', '-b', 'main');
    git('commit', '-q', '--allow-empty', '-m', 'a');
    git('init', '-q', '--bare', '../origin.git');
    const trace = join(dir, 'trace.json');
    execFileSync('git', ['push', '-q', '../origin.git', 'main'], { cwd: repo, env: { ...GIT_ENV, GIT_TRACE2_EVENT: trace }, stdio: 'ignore' });
    const started = readFileSync(trace, 'utf8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as { event: string; argv?: string[] });
    assert.ok(started.some((e) => e.event === 'child_start' && (e.argv ?? []).some((word) => word.startsWith('git-receive-pack'))), 'the push started no receive-pack');
    const upkeep = started.filter((e) => e.event === 'child_start' && (e.argv ?? []).some((word) => word === 'maintenance' || word === 'gc'));
    assert.deepEqual(upkeep.map((e) => e.argv!.join(' ')), []);
  });
});

test('question 95: harness: the type stripping warning of Node 24.0 is taken out of the output of the suite\'s own programs, and nothing else', () => {
  const warning = '(node:42) ExperimentalWarning: Type Stripping is an experimental feature and might change at any time\n(Use `node --trace-warnings ...` to show where the warning was created)\n';
  assert.equal(withoutTypeStrippingWarning(`${warning}agent-trial: claude is not on the PATH\n`), 'agent-trial: claude is not on the PATH\n');
  const other = '(node:42) ExperimentalWarning: The Fetch API is an experimental feature\n(Use `node --trace-warnings ...` to show where the warning was created)\n';
  assert.equal(withoutTypeStrippingWarning(other), other);
  assert.equal(withoutTypeStrippingWarning('a\n'), 'a\n');
});

test('question 95: tests/run.ts --skip <id> leaves the tests of that id out of the run and runs the rest', () => {
  const env: NodeJS.ProcessEnv = { ...process.env, LAWCHECK_RECORD: '' };
  // Under node --test this process carries NODE_TEST_CONTEXT, which makes a nested node --test report to its parent instead of printing.
  delete env.NODE_TEST_CONTEXT;
  const ran = (...extra: string[]) => spawnSync(process.execPath, [join(ROOT, 'tests', 'run.ts'), 'commit', 'tests/contract/numbers.test.ts', ...extra], { cwd: ROOT, encoding: 'utf8', env });
  const all = ran();
  assert.equal(all.status, 0, all.stdout + all.stderr);
  const total = /ran 1 test files, (\d+) tests: \1 passed, 0 failed/.exec(all.stdout);
  assert.ok(total !== null, all.stdout);
  const skipped = ran('--skip', 'R-73');
  assert.equal(skipped.status, 0, skipped.stdout + skipped.stderr);
  const left = Number(total![1]) - 1;
  assert.match(skipped.stdout, new RegExp(`ran 1 test files, ${left} tests: ${left} passed, 0 failed`));
  const refused = ran('--skip', 'nothing');
  assert.equal(refused.status, 2, refused.stdout + refused.stderr);
  assert.match(refused.stderr + refused.stdout, /--skip takes a test id/);
});
