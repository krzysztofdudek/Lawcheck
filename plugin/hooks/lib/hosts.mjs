// Cursor and Antigravity CLI name the workspace beside cwd or in its place, and Antigravity CLI starts a hook in the plugin's own folder,
// so there the current folder is no stand-in.
export function startDir(input, host) {
  if (typeof input.cwd === 'string' && input.cwd !== '') return input.cwd;
  const roots = input.workspacePaths ?? input.workspace_roots;
  const root = Array.isArray(roots) ? roots[0] : undefined;
  if (typeof root === 'string' && root !== '') return root;
  return host.startsInPlugin ? null : process.cwd();
}

function claudeContext(text) {
  return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } };
}

export const HOSTS = {
  'claude-code': { setup: '/lawcheck:setup', context: claudeContext, tellsUser: true },
  codex: { setup: '$lawcheck:setup', context: claudeContext, tellsUser: true },
  copilot: { setup: '/lawcheck:setup', context: (text) => ({ additionalContext: text }), tellsUser: false },
  antigravity: {
    // Antigravity CLI types a skill without the name of its plugin.
    setup: '/setup',
    context: (text) => ({ injectSteps: [{ systemMessage: { systemMessage: text } }] }),
    tellsUser: false,
    startsInPlugin: true,
  },
};

// Cursor runs the hook of the Claude Code plugin as it is, with no --host, so the hook knows Cursor by cursor_version in its input and HOSTS does not list it.
export const CURSOR = { ...HOSTS['claude-code'], tellsUser: false };
