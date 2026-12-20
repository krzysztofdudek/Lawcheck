export type GuardLine =
  | { about: 'listing' }
  | { about: 'folder'; adding: boolean; path: string }
  | { about: 'group'; adding: boolean; pid: number; started: number | undefined }
  | { about: 'runner'; adding: boolean; pid: number };

// What a line is about stands in its second character: w the list of processes the guard starts on Windows, d a folder, g the root of a program's group, a digit a runner. A path stands last, as it holds any character but a line break.
export function guardLine(line: GuardLine): string {
  if (line.about === 'listing') return '+w\n';
  const sign = line.adding ? '+' : '-';
  if (line.about === 'folder') return `${sign}d${line.path}\n`;
  if (line.about === 'runner') return `${sign}${line.pid}\n`;
  return `${sign}g${line.pid}${line.started === undefined ? '' : ` ${line.started}`}\n`;
}

export function readGuardLine(text: string): GuardLine | null {
  if (text === '+w') return { about: 'listing' };
  const adding = text.startsWith('+');
  if (!adding && !text.startsWith('-')) return null;
  if (text[1] === 'd') return { about: 'folder', adding, path: text.slice(2) };
  const group = text[1] === 'g';
  const [pid, said] = text.slice(group ? 2 : 1).split(' ').map(Number);
  if (pid === undefined || !Number.isInteger(pid) || pid <= 0) return null;
  if (!group) return { about: 'runner', adding, pid };
  return { about: 'group', adding, pid, started: Number.isFinite(said) ? said : undefined };
}

// The worker gives each line to the main thread, which owns the guard. start is false for a line that only takes something back, which starts no guard.
export interface GuardCall {
  line: string;
  start: boolean;
}

export interface GuardRefusal {
  message: string;
  code: string | undefined;
}

export function readGuardCall(message: unknown): GuardCall {
  return message as GuardCall;
}

export function readGuardRefusal(message: unknown): GuardRefusal {
  return message as GuardRefusal;
}
