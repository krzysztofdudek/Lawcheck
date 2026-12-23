import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as childProcess from 'node:child_process';
import { CLI, CouldNotRun, expectBroken, HOOK, ROOT, startProgram, startShell, startTool, unpackTarball } from '../harness/tool.ts';
import type { Shell } from '../harness/tool.ts';
import { jsonProblem } from '../harness/invariants.ts';
import { ENV, WINDOWS, fake, inTemp, repository } from './harness-bench.ts';

test('question 95: harness: two runs at once in one repository are checked together when the last ends', async () => {
  await inTemp(async (dir) => {
    const repo = repository(dir);
    const quiet = fake(dir, "setTimeout(() => process.stdout.write('lawcheck: PASS\\n'), 200);");
    const writes = fake(dir, "writeFileSync('w.txt', 'w');");
    const waits = fake(dir, 'setTimeout(() => {}, 500);');
    const at = (cli: string) => startTool(repo, ['check'], ENV, { cli }).ended;
    const both = await Promise.all([at(quiet), at(quiet)]);
    assert.deepEqual(both.map((run) => run.code), [0, 0]);
    const one = at(writes);
    const other = at(waits);
    assert.equal((await one).code, 0);
    assert.match((await expectBroken('harness-7', () => other)).message, /w\.txt/);
  });
});

test('question 95: harness: the packed tarball starts as the package bin, and nothing else starts Lawcheck as a program', async () => {
  await inTemp(async (dir) => {
    const cli = unpackTarball(dir);
    const version = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;
    assert.equal((await startTool(dir, ['--version'], ENV, { cli }).ended).stdout, `${version}\n`);
    assert.throws(() => startProgram([CLI], dir, ENV), /is Lawcheck itself/);
    assert.throws(() => startProgram([HOOK, 'session-start'], dir, ENV), /is Lawcheck itself/);
    assert.throws(() => startProgram([cli], dir, ENV), /is Lawcheck itself/);
  });
});

test('question 95: harness: a missing build is "could not run", never a pass', async () => {
  await inTemp(async (dir) => {
    assert.throws(() => startTool(dir, ['check'], ENV, { cli: join(dir, 'missing.js') }), CouldNotRun);
  });
});

test('question 95: harness: a start of Lawcheck that does not come from the harness fails the test, through every function of child_process and however it is spelt', async () => {
  await inTemp(async (dir) => {
    const cp = childProcess as unknown as Record<string, (...args: unknown[]) => unknown>;
    const calls: [string, unknown[]][] = [
      ['spawn', [process.execPath, [CLI, '--version']]],
      ['spawnSync', [process.execPath, [CLI.split('\\').join('/'), 'check']]],
      ['execFile', [process.execPath, [join(dir, 'copy', 'dist', 'cli.js')]]],
      ['execFileSync', [process.execPath, [HOOK, 'session-start']]],
      ['exec', [`node ${join('dist', 'cli.js')} check`]],
      ['execSync', [`"${process.execPath}" "${CLI}" check`]],
      ['fork', [CLI, ['check']]],
      ['spawnSync', ['lawcheck', ['check']]],
      ['execFileSync', [join(dir, 'bin', 'lawcheck.cmd'), ['check']]],
    ];
    for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync', 'fork']) assert.ok(calls.some(([called]) => called === name), name);
    for (const [name, args] of calls) assert.throws(() => cp[name]!(...args), /a test started Lawcheck by hand/, `${name} ${JSON.stringify(args)}`);
    const run = childProcess.spawnSync;
    assert.equal(run(process.execPath, ['-e', 'process.exit(0)']).status, 0);
  });
});

test('question 95: harness: a start of Lawcheck through a shell line that does not come from the harness fails the test', () => {
  const cp = childProcess as unknown as Record<string, (...args: unknown[]) => unknown>;
  const calls: [string, unknown[]][] = [
    ['spawnSync', ['sh', ['-c', 'lawcheck --version']]],
    ['execFileSync', ['/bin/bash', ['-c', 'cd repo && lawcheck check --base main']]],
    ['spawn', ['powershell.exe', ['-NoProfile', '-Command', '& lawcheck check']]],
    ['spawnSync', ['C:\\Windows\\System32\\cmd.exe', ['/d', '/c', 'lawcheck.cmd check']]],
    ['execSync', ['PATH=bin:$PATH lawcheck check']],
    ['execSync', ['node ./node_modules/.bin/lawcheck check']],
    ['spawnSync', ['npx', ['--no-install', 'lawcheck', 'check'], { shell: true }]],
    ['execFileSync', ['sh', ['-c', 'node dist/cli.js check']]],
  ];
  for (const [name, args] of calls) assert.throws(() => cp[name]!(...args), /a test started Lawcheck by hand/, `${name} ${JSON.stringify(args)}`);
  for (const [name, args] of [
    ['spawnSync', ['sh', ['-c', 'echo lawcheck-test-1 lawchecks']]],
    ['spawnSync', ['git', ['-c', 'x.y=lawcheck check', '--version']]],
  ] as [string, unknown[]][]) assert.doesNotThrow(() => cp[name]!(...args), `${name} ${JSON.stringify(args)}`);
});

test('question 95: harness: a start through a shell checks its run as every start of the tool is checked', async () => {
  await inTemp(async (dir) => {
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    const shim = (body: string) => {
      const script = fake(dir, body);
      writeFileSync(join(bin, 'lawcheck'), `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, { mode: 0o755 });
      writeFileSync(join(bin, 'lawcheck.cmd'), `@"${process.execPath}" "${script}" %*\r\n`);
    };
    const shell: Shell = WINDOWS ? 'cmd' : 'sh';
    const env = { PATH: `${bin}${WINDOWS ? ';' : ':'}${ENV.PATH}` };
    shim("process.stdout.write('lawcheck: PASS  1 named file\\n');");
    const run = await startShell({ shell, line: 'lawcheck check ./a.txt' }, dir, ENV, { env }).ended;
    assert.equal(run.stdout, 'lawcheck: PASS  1 named file\n');
    assert.equal(run.code, 0);
    shim("process.stdout.write('lawcheck: PASS\\x1b[2K\\n');");
    const forged = await expectBroken('harness-2', () => startShell({ shell, line: 'lawcheck check' }, dir, ENV, { env }).ended);
    assert.match(forged.message, /U\+001B/);
    shim("process.stderr.write('noise\\n');");
    await expectBroken('harness-4', () => startShell({ shell, line: 'lawcheck check' }, dir, ENV, { env }).ended);
    shim("process.exit(3);");
    await expectBroken('harness-1', () => startShell({ shell, line: 'lawcheck check' }, dir, ENV, { env }).ended);
    assert.throws(() => startShell({ shell, line: 'echo lawcheck' }, dir, ENV, { env }), /a shell line starts lawcheck by its name/);
  });
});

test('test 2262: a document is held to the schemas of the folder it is given, so a release keeps its own promise, and to those of this checkout without one (control)', async () => {
  const document = { schema: 'lawcheck-docs/0', topics: [{ id: 'law', title: 'The law file', section: 'Reference' }] };
  const printed = (value: object): string => `${JSON.stringify(value, null, 2)}\n`;
  const older = { type: 'object', required: ['schema', 'pages'], additionalProperties: false, properties: { schema: { const: 'lawcheck-docs/0' }, pages: { type: 'number' } } };
  await inTemp(async (dir) => {
    writeFileSync(join(dir, 'lawcheck-docs-0.json'), JSON.stringify(older));
    assert.equal(jsonProblem(printed(document), 0).problem, null);
    assert.match(jsonProblem(printed(document), 0, dir).problem!, /^the document breaks lawcheck-docs\/0: /);
    assert.equal(jsonProblem(printed({ schema: 'lawcheck-docs/0', pages: 12 }), 0, dir).problem, null);
    assert.match(jsonProblem(printed({ schema: 'lawcheck-docs/0', pages: 12 }), 0).problem!, /^the document breaks lawcheck-docs\/0: /);
    assert.match(jsonProblem(printed({ schema: 'lawcheck-init/0' }), 0, dir).problem!, /^no schema file for lawcheck-init\/0 in /);
  });
});
