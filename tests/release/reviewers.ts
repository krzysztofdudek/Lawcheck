import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { startTool, started, type Env, type StartTool } from './start.ts';

// The reviewers that can be asked for real, and the way to each: a program on PATH that is signed in, or an address given in a variable. The other three are held by the stand-ins of the daily tests.
export const REVIEWERS = {
  'claude-code': { program: 'claude' },
  codex: { program: 'codex' },
  ollama: { program: null, key: false },
  anthropic: { program: null, key: true },
  openai: { program: null, key: true },
  'openai-compatible': { program: null, key: true },
} as const;
export type Reviewer = keyof typeof REVIEWERS;
export const NAMES = Object.keys(REVIEWERS) as Reviewer[];

const LAW = `lawcheck: 0.1.0

rules:
  clear-errors:
    why: An error a caller sees says what happened and what to do next.

types:
  source:
    about: Everything that ships.
    paths: ["src/**/*.ts"]
    rules: [clear-errors]
`;
const RULE = `Every error message a caller can see says what happened and what the caller can do next.

Report each thrown error or returned error message that leaves one of the two out.
`;
export const GOOD = 'src/load.ts';
export const BAD = 'src/save.ts';
const FILES: Record<string, string> = {
  '.lawcheck/law.yaml': LAW,
  '.lawcheck/rules/clear-errors.md': RULE,
  [GOOD]: "export function load(name: string): string {\n  if (name === '') throw new Error('No file was named, so nothing was loaded. Pass the name of a file.');\n  return name;\n}\n",
  [BAD]: "export function save(name: string): string {\n  if (name === '') throw new Error('failed');\n  return name;\n}\n",
};
const EXPECTED = { good: 'pass', bad: 'fail' } as const;

// What of the caller's environment would send a question somewhere else than the way named above.
const DROPPED = /^(LAWCHECK_|ANTHROPIC_(API_KEY|AUTH_TOKEN|BASE_URL)$|OPENAI_(API_KEY|BASE_URL)$|CODEX_API_KEY$)/;
const kept = (env: Env): Env => Object.fromEntries(Object.entries(env).filter(([name]) => !DROPPED.test(name)));

const GIT = { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };

export interface Answered {
  good: string;
  bad: string;
}

export const correct = (answered: Answered): boolean => answered.good === EXPECTED.good && answered.bad === EXPECTED.bad;

interface Question {
  // The root of the checkout whose build asks.
  root: string;
  reviewer: Reviewer;
  model: string | undefined;
  env: Env;
  start: StartTool;
}

async function committed(dir: string, config: string, env: Env): Promise<void> {
  for (const [path, text] of Object.entries({ ...FILES, '.lawcheck/config.yaml': config })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['commit', '-q', '-m', 'questions']]) {
    const done = await started({ program: 'git', args: ['-c', 'core.hooksPath=/dev/null', ...args], cwd: dir, env: { ...env, ...GIT } });
    if (done.code !== 0) throw new Error(`git ${args.join(' ')} failed: ${done.stderr}`);
  }
}

// The two questions to one reviewer, through the build of the checkout, as a person asks them with lawcheck try.
async function ask({ root, reviewer, model, env, start }: Question): Promise<{ answered: Answered; said: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'lawcheck-question-'));
  try {
    await committed(dir, `reviewer:\n  provider: ${reviewer}\n${model === undefined ? '' : `  model: ${JSON.stringify(model)}\n`}`, env);
    const args = ['try', 'clear-errors', GOOD, BAD, '--max-calls', '4', '--json'];
    const done = await start(join(root, 'dist', 'bin.cjs'), { args, cwd: dir, env });
    const document = JSON.parse(done.stdout) as { runs?: { file: string; verdict: string | null }[]; errors?: { code: string; message: string }[] };
    const verdictOf = (file: string) => document.runs?.find((run) => run.file === file)?.verdict ?? 'error';
    const said = (document.errors ?? []).map(({ code, message }) => `${code}: ${message}`).join('; ');
    return { answered: { good: verdictOf(GOOD), bad: verdictOf(BAD) }, said };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const variableOf = (reviewer: Reviewer, part: 'ENDPOINT' | 'KEY' | 'MODEL') => `LAWCHECK_RELEASE_${reviewer.toUpperCase().replaceAll('-', '_')}_${part}`;

function onPath(program: string, env: Env): boolean {
  const names = process.platform === 'win32' ? [`${program}.cmd`, `${program}.exe`] : [program];
  return (env.PATH ?? env.Path ?? '').split(delimiter).some((folder) => folder !== '' && names.some((name) => existsSync(join(folder, name))));
}

// What is missing before a reviewer can be asked, or null.
export function missing(reviewer: Reviewer, env: Env): string | null {
  const way = REVIEWERS[reviewer];
  if (way.program !== null) return onPath(way.program, env) ? null : `the program ${way.program} is not on PATH`;
  const needed = (way.key ? ['ENDPOINT', 'KEY', 'MODEL'] as const : ['ENDPOINT', 'MODEL'] as const).map((part) => variableOf(reviewer, part));
  const unset = needed.filter((name) => (env[name] ?? '') === '');
  return unset.length === 0 ? null : `set ${unset.join(', ')}`;
}

export function askReal({ root, reviewer, env, start }: Omit<Question, 'model'>): Promise<{ answered: Answered; said: string }> {
  const endpoint = env[variableOf(reviewer, 'ENDPOINT')];
  const key = env[variableOf(reviewer, 'KEY')];
  const way = REVIEWERS[reviewer].program === null ? { LAWCHECK_REVIEWER_ENDPOINT: endpoint, LAWCHECK_REVIEWER_KEY: key } : {};
  return ask({ root, reviewer, start, model: env[variableOf(reviewer, 'MODEL')] || undefined, env: { ...kept(env), ...way } });
}

const PASS = '{"verdict":"pass","findings":[]}';

// A program that writes down how it was called and what it was given, and answers pass. codex first asks it for its MCP servers.
function standInProgram(folder: string, name: string, log: string): void {
  const script = join(folder, `${name}.cjs`);
  const record = `require('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args: process.argv.slice(2), text }) + '\\n');`;
  writeFileSync(script, `let text = '';\nprocess.stdin.on('data', (chunk) => (text += chunk)).on('end', () => {\n  ${record}\n  process.stdout.write(process.argv[2] === 'mcp' ? '[]' : ${JSON.stringify(PASS)});\n});\n`);
  writeFileSync(join(folder, name), `#!/usr/bin/env node\nrequire(${JSON.stringify(script)});\n`);
  chmodSync(join(folder, name), 0o755);
  if (process.platform === 'win32') writeFileSync(join(folder, `${name}.cmd`), `@"${process.execPath}" "${script}" %*\r\n`);
}

// A service that writes down each request and answers pass in every form at once.
async function standInService(seen: string[]): Promise<{ url: string; close: () => void }> {
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      seen.push(JSON.stringify({ path: request.url, version: request.headers['anthropic-version'], body }));
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ content: [{ type: 'text', text: PASS }], choices: [{ message: { content: PASS } }], message: { content: PASS } }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, close: () => void server.close() };
}

async function sentTo({ root, reviewer, start }: Pick<Question, 'root' | 'reviewer' | 'start'>, folder: string): Promise<string[]> {
  const { program } = REVIEWERS[reviewer];
  const seen: string[] = [];
  const log = join(folder, `${reviewer}.log`);
  if (program !== null) standInProgram(folder, program, log);
  const service = program === null ? await standInService(seen) : null;
  try {
    const way = service === null ? {} : { LAWCHECK_REVIEWER_ENDPOINT: service.url, LAWCHECK_REVIEWER_KEY: 'stand-in' };
    const env = { PATH: [folder, dirname(process.execPath), process.env.PATH].join(delimiter), HOME: folder, USERPROFILE: folder, SystemRoot: process.env.SystemRoot, ...way };
    const { answered, said } = await ask({ root, reviewer, start, model: service === null ? undefined : 'the-model', env });
    if (answered.good !== 'pass' || answered.bad !== 'pass') throw new Error(`the build cannot ask a stand-in for ${reviewer}: ${said || 'no verdict'}`);
    return program === null ? seen : readFileSync(log, 'utf8').split('\n').filter((line) => line !== '');
  } finally {
    service?.close();
  }
}

// The hash of what a build sends a reviewer: the finished text of both questions, and the arguments of the program or the request of the service. No model is asked, and where the code that builds them lives does not count.
export async function questionHash(root: string, reviewer: Reviewer, start: StartTool = startTool): Promise<string> {
  const folder = mkdtempSync(join(tmpdir(), 'lawcheck-stand-in-'));
  try {
    const sent = await sentTo({ root, reviewer, start }, folder);
    return createHash('sha256').update(sent.sort().join('\n')).digest('hex');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
