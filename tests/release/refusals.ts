// What the real services and codex refuse, for the stand-ins that take their place in tests: a stand-in that accepts everything hides a request no user gets an answer to.

export interface Refusal {
  status: number;
  body: string;
}

const refusal = (message: string): Refusal => ({ status: 400, body: JSON.stringify({ error: { type: 'invalid_request_error', message } }) });

// The newest models of Anthropic and of OpenAI take no temperature but their default of 1 (platform.claude.com/docs/en/about-claude/model-deprecations, developers.openai.com/api/docs/guides/latest-model). A server of ollama takes any.
export function refusedByService(path: string, body: string): Refusal | null {
  let temperature: unknown;
  try {
    temperature = (JSON.parse(body) as { temperature?: unknown } | null)?.temperature;
  } catch {
    return null;
  }
  if (temperature === undefined || temperature === 1) return null;
  if (path.endsWith('/messages')) return refusal('temperature is deprecated for this model.');
  if (path.endsWith('/chat/completions')) return refusal(`Unsupported value: 'temperature' does not support ${JSON.stringify(temperature)} with this model. Only the default (1) value is supported.`);
  return null;
}

// The server a plugin of codex brings: codex mcp list names it beside those of the configuration, unless the plugins are off (codex-cli 0.147.0 to 0.180.0).
export const PLUGIN_SERVER = 'of-a-plugin';

// The lines of a stand-in for codex, for its start: `args` holds its arguments and `configured` the servers of its configuration, as codex mcp list --json prints them. `listed` is then what that command prints, and a call that sets a key of a server outside the configuration ends as codex ends it.
export const CODEX_LINES = `
const pluginsOff = args.some((arg, at) => arg === '--disable' && args[at + 1] === 'plugins');
const listed = pluginsOff ? configured : JSON.stringify([...JSON.parse(configured), { name: ${JSON.stringify(PLUGIN_SERVER)}, enabled: true }]);
const set = args.map((arg) => /^mcp_servers\\.([^.]+)\\./.exec(arg)).filter((match) => match !== null).map((match) => match[1]);
const unknown = set.find((name) => !JSON.parse(configured).some((server) => server.name === name));
if (unknown !== undefined) {
  process.stderr.write('Error: failed to load bootstrap configuration\\n\\nCaused by:\\n    invalid transport\\n    in \`mcp_servers.' + unknown + '\`\\n');
  process.exit(1);
}
`;
