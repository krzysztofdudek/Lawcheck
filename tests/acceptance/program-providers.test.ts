import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { F, F_PATH, pathWith, run, SECOND, withR, write } from './helpers.ts';
import { configOf, fakeEnv, named, PROGRAMS, record, type Program } from './program-bench.ts';
import { PLUGIN_SERVER } from '../release/refusals.ts';
import { benchOf, casesOf, heldOutput, pastTimeout } from './program-cases.ts';

async function programCases(program: Program): Promise<void> {
  const b = benchOf(program);
  await Promise.all(casesOf(b).map(([what, body]) => named(program, what, body)));
  // These two cases are timed by this process, so each runs alone: the setup of the other cases and the harness's checks of their runs are synchronous and hold this process for seconds, on Windows and on a loaded macOS runner.
  await named(program, 'past its timeout, which bounds the whole call', () => pastTimeout(b));
  await named(program, 'a child that leaves the group and holds the output', () => heldOutput(b));
}

test('test 406: codex', () => programCases(PROGRAMS[0]!));
test('test 407: gemini-cli', () => programCases(PROGRAMS[1]!));
test('test 408: copilot-cli', () => programCases(PROGRAMS[2]!));

test('test 409: a copilot inside the folder of the VS Code extension is passed over', async () => {
  await withR(async (r, dir) => {
    write(r, F_PATH, F);
    const stub = join(dir, 'Code', 'User', 'globalStorage', 'github.copilot-chat', 'copilotCli');
    mkdirSync(stub, { recursive: true });
    writeFileSync(join(stub, 'copilot'), `#!/usr/bin/env node\nrequire('node:fs').writeFileSync(${JSON.stringify(join(dir, 'stub.txt'))}, 'started');\nprocess.exit(9);\n`);
    chmodSync(join(stub, 'copilot'), 0o755);
    if (process.platform === 'win32') writeFileSync(join(stub, 'copilot.cmd'), `@"${process.execPath}" "${join(stub, 'copilot')}" %*\r\n`);
    const env = fakeEnv(PROGRAMS[2]!, dir, 'answer');
    const result = await run(r, null, ['--review', '--base', 'main'], { env: { ...env, PATH: pathWith(stub, join(dir, 'bin')) } });
    assert.equal(result.stdout, SECOND);
    assert.equal(result.code, 1);
    assert.ok(!existsSync(join(dir, 'stub.txt')));
  }, configOf('copilot-cli'));
});

test('test 2483: codex starts no MCP server of the user: the plugins are off, and a server of the configuration is switched off by name', async () => {
  const program = PROGRAMS[0]!;
  for (const servers of [[], ['configured']]) {
    await withR(async (r, dir) => {
      write(r, F_PATH, F);
      const env = fakeEnv(program, dir, 'answer', { FAKE_CODEX_MCP: JSON.stringify(servers.map((name) => ({ name, enabled: true }))) });
      const result = await run(r, null, ['--review', '--base', 'main'], { env });
      assert.equal(result.stdout, SECOND);
      const { args } = record(dir);
      assert.deepEqual(args, program.args(null, args, servers));
      assert.equal(args[args.indexOf('plugins') - 1], '--disable');
      assert.ok(!args.join(' ').includes(PLUGIN_SERVER), args.join(' '));
    }, configOf('codex'));
  }
});
