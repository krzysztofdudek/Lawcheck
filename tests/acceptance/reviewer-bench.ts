import { fakeWrites } from '../harness/tool.ts';
import { killGroup as endGroup } from '../../dist/adapters/processes/end-program.js';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeFakeClaude } from './fake-reviewer.ts';
import { pathWith, write } from './helpers.ts';

export const UNREACHABLE = 'src/core/refund.ts  error[reviewer-unreachable]  ';

export const killGroup = (pid: number, signal: NodeJS.Signals): boolean => endGroup(process.env, pid, signal);

export function config(text: string) {
  return { onMain: (r: string) => write(r, '.lawcheck/config.yaml', text) };
}

export function errorLine(stdout: string, prefix: string): string | undefined {
  return stdout.split('\n').find((line) => line.startsWith(prefix));
}

export const CLAUDE_ARGS = ['--print', '--output-format', 'json', '--model', 'test-model', '--tools', '', '--disable-slash-commands', '--setting-sources', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--no-session-persistence'];

// A folder holding git and nothing else, so that no claude installed beside git is found: a link to git where links work, and git's own folder on Windows, where git needs its folder and claude installs elsewhere.
export function claudeEnv(dir: string, mode: string, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const bin = writeFakeClaude(join(dir, 'bin'));
  fakeWrites(dir, ['record.json']);
  return { PATH: pathWith(bin), FAKE_CLAUDE_MODE: mode, FAKE_CLAUDE_RECORD: join(dir, 'record.json'), ...extra };
}

export const CLAUDE_CONFIG = 'reviewer:\n  provider: claude-code\n  model: test-model\n';

export async function waitFor(condition: () => boolean, ms: number): Promise<boolean> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (condition()) return true;
    await new Promise((done) => setTimeout(done, 50));
  }
  return condition();
}

// Each script prints the id of the program it starts. holder.mjs stays running with its child below it; leave.mjs ends and leaves its child running, detached, as cmd.exe leaves what it started on Windows.
export const HOLDER = "import { spawn } from 'node:child_process';\nconst c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });\nprocess.stdout.write(String(c.pid) + '\\n');\nsetInterval(() => {}, 1000);\n";

export const LEAVE = "import { spawn } from 'node:child_process';\nconst c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: true });\nc.unref();\nprocess.stdout.write(String(c.pid) + '\\n');\n";

export async function startScript(dir: string, name: string, text: string, ends: boolean): Promise<{ pid: number; child: number }> {
  writeFileSync(join(dir, name), text);
  const parent = spawn(process.execPath, [join(dir, name)], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  const closed = new Promise((done) => parent.on('close', done));
  const child = await new Promise<number>((done) => parent.stdout!.setEncoding('utf8').once('data', (line: string) => done(Number(line.trim()))));
  if (ends) await closed;
  return { pid: parent.pid!, child };
}

// The guard may wait 10 seconds for its list and then take one itself, which PowerShell gave up to 6.2 seconds after its start on a Windows runner.
export const GUARD_ENDS_MS = 30_000;
