// Cursor runs a plugin's hook from the plugin's own folder and gives the session start no cwd, so the workspace it names stands in.
export function startDir(input) {
  if (typeof input.cwd === 'string' && input.cwd !== '') return input.cwd;
  const root = Array.isArray(input.workspace_roots) ? input.workspace_roots[0] : undefined;
  return typeof root === 'string' && root !== '' ? root : process.cwd();
}

function claudeContext(text) {
  return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } };
}

export const HOSTS = {
  'claude-code': { setup: '/lawcheck:setup', context: claudeContext, tellsUser: true },
  codex: { setup: '$lawcheck:setup', context: claudeContext, tellsUser: true },
  copilot: { setup: '/lawcheck:setup', context: (text) => ({ additionalContext: text }), tellsUser: false },
};

// Cursor runs the hook of the Claude Code plugin as it is, with no --host, so the hook knows Cursor by cursor_version in its input and HOSTS does not list it.
export const CURSOR = { ...HOSTS['claude-code'], tellsUser: false };
