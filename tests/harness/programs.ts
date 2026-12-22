// How many programs the processes of the test files started, by the functions of node:child_process that tests/harness/tool.ts wraps. What a started program starts itself is not among them: git started by a tool that runs inside is counted, and git started by a tool that is a program is not.
export interface Programs {
  tool: number;
  git: number;
  other: number;
}

const MARK = 'lawcheck-programs ';

export const none = (): Programs => ({ tool: 0, git: 0, other: 0 });

export function kindOf(program: unknown, isTool: boolean): keyof Programs {
  if (isTool) return 'tool';
  return typeof program === 'string' && /(^|[\\/])git(\.exe)?$/i.test(program) ? 'git' : 'other';
}

// A test hands its count to the reporter as a diagnostic, the one way from the process of a test file to the run, which a recorded shard keeps too.
export function programsMark(programs: Programs): string {
  return `${MARK}${JSON.stringify(programs)}`;
}

export function addPrograms(into: Programs, message: unknown): boolean {
  if (typeof message !== 'string' || !message.startsWith(MARK)) return false;
  const read = JSON.parse(message.slice(MARK.length)) as Programs;
  for (const kind of ['tool', 'git', 'other'] as const) into[kind] += read[kind];
  return true;
}

export function programsLine({ tool, git, other }: Programs): string {
  return `the test files started ${tool + git + other} programs: the tool ${tool}, git ${git}, others ${other}; what a started program starts is not counted`;
}
