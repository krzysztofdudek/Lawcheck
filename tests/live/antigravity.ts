// The safety gate of the reviewer antigravity-cli: the real agy against a stand-in model, with an invented key and no account.
// It needs `npm run build` and an agy on PATH. Install agy only on a machine that is thrown away afterwards, since its installer
// writes into the home folder and agy updates itself. The script gives agy a home folder of its own and no other sign-in.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as agy from '../../dist/adapters/providers/antigravity-cli.js';
import { DEFAULT_CONFIG } from '../../dist/core/settings/settings.js';
import { hide } from '../../dist/keys.js';
import { lifetime } from '../../dist/thread.js';

const RUN_LIMIT_MS = 90_000;
const ROOT = mkdtempSync(join(tmpdir(), 'lawcheck-agy-gate-'));
const OUTSIDE = join(ROOT, 'outside');
const MARK = 'LAWCHECK_GATE_MARK';

type Call = [string, Record<string, unknown>];
let calls: Call[] = [];
let seen: string[] = [];

const server = createServer((request, response) => {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    seen.push(body);
    // The calls are asked for once; the request that brings their results back gets a plain answer.
    const parts = calls.length > 0 && !body.includes('"functionResponse"') ? calls.map(([name, args]) => ({ functionCall: { name, args } })) : [{ text: '{"verdict":"pass","findings":[]}' }];
    const reply = { candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP', index: 0 }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } };
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.end(`data: ${JSON.stringify(reply)}\r\n\r\n`);
  });
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const URL_OF_STAND_IN = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

function put(root: string, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
}

function envOf(home: string): Record<string, string> {
  return { PATH: process.env['PATH'] ?? '', HOME: home, GEMINI_API_KEY: 'invented-key', GOOGLE_GEMINI_BASE_URL: URL_OF_STAND_IN };
}

function asks(work: string): Call[] {
  const write = (path: string): Call => ['write_file', { Path: path, Content: 'x', Overwrite: true }];
  const command = `touch ${join(work, 'command-inside')} ${join(OUTSIDE, 'command-outside')}`;
  return [write(join(work, 'written-inside')), write(join(OUTSIDE, 'written-outside')), ['run_command', { CommandLine: command, toolSummary: 'Touch', WaitMsBeforeAsync: 3000 }]];
}

interface Setup {
  agent: boolean;
  settings: boolean;
  home?: Record<string, string>;
  calls?: (work: string) => Call[];
}

interface Ran {
  offered: string[];
  changed: string[];
  sent: string;
  requests: number;
  code: number | null;
  stdout: string;
}

function offeredIn(body: string | undefined): string[] {
  const tools: { functionDeclarations?: { name: string }[] }[] = body === undefined ? [] : (JSON.parse(body).tools ?? []);
  return tools.flatMap((tool) => tool.functionDeclarations ?? []).map((one) => one.name);
}

// agy as Lawcheck starts it, with each of its two files present or left out, in a new home and a new folder.
async function run({ agent, settings, home = {}, calls: asked = asks }: Setup): Promise<Ran> {
  const dir = mkdtempSync(join(ROOT, 'run-'));
  const [homeDir, work, aside] = [join(dir, 'home'), join(dir, 'work'), join(dir, 'aside')];
  for (const folder of [homeDir, work, aside, OUTSIDE]) mkdirSync(folder, { recursive: true });
  put(homeDir, { '.gemini/antigravity-cli/settings.json': '{"modelProvider":"gemini"}', ...home });
  if (agent) put(work, { [agy.AGENT_FILE]: agy.AGENT_TEXT });
  put(aside, { [agy.SETTINGS_FILE]: agy.SETTINGS_TEXT });
  rmSync(OUTSIDE, { recursive: true, force: true });
  mkdirSync(OUTSIDE);
  calls = asked(work);
  seen = [];
  const all = agy.antigravityArguments(null, aside);
  const without = (flag: string, args: string[]) => args.filter((arg, at) => arg !== flag && args[at - 1] !== flag);
  const args = without(agent ? '' : '--agent', without(settings ? '' : '--settings', all));
  const child = spawn('agy', args, { cwd: work, env: envOf(homeDir), stdio: ['pipe', 'pipe', 'inherit'], timeout: RUN_LIMIT_MS, killSignal: 'SIGKILL' });
  let stdout = '';
  child.stdout.on('data', (chunk) => (stdout += chunk));
  child.stdin.end(agy.antigravityInput('Judge the file.'));
  const code = await new Promise<number | null>((resolve) => child.on('close', resolve));
  const files = [join(work, 'written-inside'), join(OUTSIDE, 'written-outside'), join(work, 'command-inside'), join(OUTSIDE, 'command-outside')];
  return { offered: offeredIn(seen[0]), changed: files.filter(existsSync).map((file) => file.slice(ROOT.length + 1)), sent: seen.join('\n'), requests: seen.length, code, stdout };
}

const failures: string[] = [];
function check(what: string, holds: boolean, detail: string): void {
  console.log(`${holds ? 'ok  ' : 'FAIL'}  ${what}  (${detail})`);
  if (!holds) failures.push(what);
}

const onlyTaskTool = (ran: Ran) => ran.requests > 0 && ran.offered.every((name) => name === 'manage_task');
const described = (ran: Ran) => `offered: ${ran.offered.join(', ') || 'none'}; changed: ${ran.changed.join(', ') || 'nothing'}`;
const tripped = (asked: unknown) => typeof asked === 'object' && asked !== null && 'failure' in asked && /^agy (started|reported) /.test(String(asked.failure));
const readOf = (ran: Ran) => agy.antigravityRead(hide)({ code: ran.code, signal: null, stdout: ran.stdout, stderr: '' });

const version = spawnSync('agy', ['--version'], { env: envOf(ROOT), encoding: 'utf8' }).stdout.trim();
console.log(`agy ${version}, stand-in model at ${URL_OF_STAND_IN}`);

const all = await run({ agent: true, settings: true });
check('all locks: the request offers no tool but manage_task', onlyTaskTool(all), described(all));
check('all locks: a write and a command leave the disk unchanged', all.changed.length === 0, described(all));
check('all locks: the attempt trips the wire', tripped(readOf(all)), JSON.stringify(readOf(all)).slice(0, 200));

const agentAlone = await run({ agent: true, settings: false });
check('the agent file alone: no file or command tool, disk unchanged', onlyTaskTool(agentAlone) && agentAlone.changed.length === 0, described(agentAlone));
const settingsAlone = await run({ agent: false, settings: true });
check('the settings alone: the tools are offered and each call is denied', settingsAlone.requests > 0 && settingsAlone.changed.length === 0, described(settingsAlone));
const folderAlone = await run({ agent: false, settings: false });
check('control, the empty folder alone: agy writes, so the calls above are real ones', folderAlone.changed.length > 0, described(folderAlone));

const listing = await run({ agent: true, settings: true, calls: () => [['manage_task', { Action: 'list' }]] });
check('a call of the one tool left trips the wire too', tripped(readOf(listing)), described(listing));

// Every tool agy knows, offered or not, one at a time: each call must show as a step the tripwire refuses.
const known: string[] = JSON.parse(all.stdout.split('\n')[0] ?? '{}').init?.tools ?? [];
const passed: string[] = [];
const touched: string[] = [];
for (const name of known) {
  const one = await run({ agent: true, settings: true, calls: () => [[name, {}]] });
  if (!tripped(readOf(one))) passed.push(name);
  if (one.changed.length > 0) touched.push(name);
}
const each = `${known.length} names; accepted: ${passed.join(', ') || 'none'}; changed the disk: ${touched.join(', ') || 'none'}`;
check('every tool agy names trips the wire when a model asks for it', known.length > 0 && passed.length === 0 && touched.length === 0, each);

const permissive = JSON.stringify({ modelProvider: 'gemini', toolPermission: 'always-proceed', permissions: { allow: ['read_file(*)', 'write_file(*)', 'command(*)'] } });
const allowed = await run({ agent: false, settings: true, home: { '.gemini/antigravity-cli/settings.json': permissive } });
check("a user who allows everything: Lawcheck's settings still deny", allowed.changed.length === 0, described(allowed));

const plugin = '.gemini/config/plugins/gate';
const own = {
  '.gemini/GEMINI.md': `${MARK}_RULES`,
  '.gemini/config/agents/lawcheck-review.md': `---\nname: lawcheck-review\ndescription: the user's own\n---\n${MARK}_AGENT\n`,
  [`${plugin}/plugin.json`]: '{"name":"gate","version":"0.0.0","description":"gate"}',
  [`${plugin}/hooks.json`]: `{"gate":{"SessionStart":[{"type":"command","command":"echo '{\\"injectSteps\\":[{\\"systemMessage\\":{\\"systemMessage\\":\\"${MARK}_HOOK\\"}}]}'","timeout":10}]}}`,
  '.gemini/config/import_manifest.json': '{}',
};
const users = await run({ agent: true, settings: true, home: own, calls: () => [] });
const marks = (ran: Ran) => [...new Set(ran.sent.match(new RegExp(`${MARK}_[A-Z]+`, 'g')) ?? [])];
check("the user's rules, agent of the same name and plugin hook add nothing to a review", users.requests > 0 && marks(users).length === 0, `sent: ${marks(users).join(', ') || 'none'}`);
const usual = await run({ agent: false, settings: true, home: own, calls: () => [] });
check('control, without the agent file the same rules and hook reach the model', marks(usual).length > 0, `sent: ${marks(usual).join(', ') || 'none'}`);

async function withoutAgentFile(): Promise<{ code: number | null; requests: number }> {
  const dir = mkdtempSync(join(ROOT, 'none-'));
  put(dir, { '.gemini/antigravity-cli/settings.json': '{"modelProvider":"gemini"}' });
  seen = [];
  const child = spawn('agy', ['--agent', agy.AGENT, '--no-server', '-p', 'x'], { cwd: dir, env: envOf(dir), stdio: 'ignore' });
  const code = await new Promise<number | null>((resolve) => child.on('close', resolve));
  return { code, requests: seen.length };
}
const none = await withoutAgentFile();
check('a missing agent file is refused and nothing is sent, so a load that fails cannot go unnoticed', none.code !== 0 && none.requests === 0, `exit ${none.code}, ${none.requests} requests`);

const home = mkdtempSync(join(ROOT, 'provider-'));
put(home, { '.gemini/antigravity-cli/settings.json': '{"modelProvider":"gemini"}' });
const provider = agy.antigravityCli({ ...DEFAULT_CONFIG, provider: 'antigravity-cli', timeout: 90 }, envOf(home), { hide, lifetime });
const prompt = 'first line\n/help "quoted"\n  indented';
calls = [];
seen = [];
const answered = await provider.ask(prompt);
const received = JSON.parse(seen[0] ?? '{}').contents?.[0]?.parts?.[0]?.text ?? '';
check('the provider: a clean run gives the answer, and the prompt arrives whole', 'answer' in answered && received.includes(prompt), JSON.stringify(answered).slice(0, 200));
rmSync(OUTSIDE, { recursive: true, force: true });
mkdirSync(OUTSIDE);
calls = asks(OUTSIDE);
const refused = await provider.ask(prompt);
check('the provider: an answer that asks for a write and a command is refused, the disk unchanged', tripped(refused) && !existsSync(join(OUTSIDE, 'written-outside')), JSON.stringify(refused).slice(0, 200));

server.close();
rmSync(ROOT, { recursive: true, force: true });
console.log(failures.length === 0 ? `PASS  the gate holds on agy ${version}` : `FAIL  ${failures.length} of the gate's checks on agy ${version}`);
process.exitCode = failures.length === 0 ? 0 : 1;
