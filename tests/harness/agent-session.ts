import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

// One session of a coding agent whose model is a server on this machine, so it takes no model, no account and no key of anyone. The server keeps the first request that carries the prompt and refuses every request, and the agent is then ended.
export type Agent = 'claude' | 'codex' | 'copilot';

export const PROMPT = 'Say LAWCHECK-SESSION-PROMPT.';
const MARKER = 'LAWCHECK-SESSION-PROMPT';
// The agents ask for a key before they ask the address they were given; this one opens nothing.
const KEY = 'stand-in';
export const SESSION_MS = 90_000;

export interface Command {
  program: string;
  args: string[];
  env: NodeJS.ProcessEnv;
}

const codexProvider = (url: string): string =>
  `model_providers.standin={name="standin",base_url="${url}/v1",env_key="STAND_IN_KEY",wire_api="responses",request_max_retries=0,stream_max_retries=0}`;

export const SESSIONS: Record<Agent, (url: string) => Command> = {
  claude: (url) => ({ program: 'claude', args: ['-p', PROMPT], env: { ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: KEY, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' } }),
  // Codex asks the user to trust a plugin's hook before it runs it, and there is no user here.
  codex: (url) => ({ program: 'codex', args: ['exec', '--dangerously-bypass-hook-trust', '--skip-git-repo-check', '-c', 'model_provider=standin', '-c', codexProvider(url), PROMPT], env: { STAND_IN_KEY: KEY } }),
  copilot: (url) => ({ program: 'copilot', args: ['-p', PROMPT], env: { COPILOT_PROVIDER_BASE_URL: `${url}/v1`, COPILOT_PROVIDER_API_KEY: KEY, COPILOT_MODEL: KEY, COPILOT_OFFLINE: 'true' } }),
};

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return value !== null && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
}

export interface Session {
  // The text of the request, or null when the agent sent none that carries the prompt.
  request: string | null;
  output: string;
}

export async function session(command: (url: string) => Command, cwd: string, env: NodeJS.ProcessEnv, limit = SESSION_MS): Promise<Session> {
  let request: string | null = null;
  let output = '';
  let end = (): void => {};
  const server = createServer((incoming, response) => {
    const chunks: Buffer[] = [];
    incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
    incoming.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      response.writeHead(400, { 'content-type': 'application/json' }).end('{"type":"error","error":{"type":"invalid_request_error","message":"a stand-in model"}}');
      if (request !== null || !body.includes(MARKER)) return;
      request = strings(JSON.parse(body)).join('\n');
      end();
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { program, args, env: own } = command(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  // A group of its own, so that what the agent started ends with it.
  const agent = spawn(program, args, { cwd, env: { ...env, ...own }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  for (const stream of [agent.stdout, agent.stderr]) stream.setEncoding('utf8').on('data', (chunk: string) => { output += chunk; });
  end = () => {
    try {
      process.kill(-agent.pid!, 'SIGKILL');
    } catch {
      // The group is gone already.
    }
  };
  const deadline = setTimeout(end, limit);
  await new Promise<void>((done) => {
    agent.on('close', () => done());
    agent.on('error', (error) => { output += error.message; done(); });
  });
  clearTimeout(deadline);
  end();
  server.closeAllConnections();
  server.close();
  return { request, output };
}

export function sessionProblem({ request }: Session, primed: string): string | null {
  // Every request holds an empty text.
  if (primed.trim() === '') return 'lawcheck prime printed nothing to look for';
  if (request === null) return 'the agent sent the stand-in model no request with the prompt';
  return request.includes(primed.trim()) ? null : 'the first request does not hold the text of lawcheck prime';
}
