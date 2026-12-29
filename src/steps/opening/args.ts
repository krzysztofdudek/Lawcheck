export const COMMANDS = ['init', 'prime', 'check', 'explain', 'try', 'docs', 'doctor', 'guard'] as const;
export type CommandName = (typeof COMMANDS)[number];

type Value = 'ref' | 'digits' | 'id' | 'path' | 'word';
type Flags = Record<string, 'switch' | Value>;

const FLAGS: Record<CommandName, Flags> = {
  init: { '--json': 'switch' },
  prime: { '--json': 'switch' },
  check: { '--full': 'switch', '--strict': 'switch', '--base': 'ref', '--law-from': 'ref', '--law': 'path', '--review': 'switch', '--again': 'switch', '--max-calls': 'digits', '--sarif': 'path', '--json': 'switch', '--tap': 'switch' },
  explain: { '--type': 'id', '--rule': 'id', '--tree': 'switch', '--uses': 'switch', '--json': 'switch' },
  try: { '--law': 'path', '--rule-file': 'path', '--types': 'id', '--project': 'switch', '--times': 'digits', '--dry-run': 'switch', '--max-calls': 'digits', '--json': 'switch' },
  docs: { '--json': 'switch' },
  doctor: { '--base': 'ref', '--reviewer': 'switch', '--json': 'switch' },
  guard: { '--law': 'word', '--on': 'word', '--json': 'switch' },
};

export interface Arguments {
  command: CommandName;
  flags: Map<string, string | true>;
  words: string[];
}

export type Read = { arguments: Arguments } | { problem: string; command: CommandName | null };

const LIST = COMMANDS.join(', ');

function what(kind: Value): string {
  return kind === 'ref' ? 'a ref' : kind === 'digits' ? 'a number' : kind === 'path' ? 'a path' : kind === 'word' ? 'a word' : 'an id';
}

function valueProblem(word: string, kind: Value, value: string | undefined): string | null {
  if (value === undefined || value.startsWith('-')) return `the flag ${word} takes ${what(kind)}`;
  if (kind !== 'digits') return null;
  if (!/^[0-9]+$/.test(value)) return `the flag ${word} takes a number of digits, not '${value}'`;
  if (!Number.isSafeInteger(Number(value))) return `the flag ${word} takes a number up to ${Number.MAX_SAFE_INTEGER}, not '${value}'`;
  return null;
}

function readWords(command: CommandName, given: string[]): Read {
  const flags = new Map<string, string | true>();
  const words: string[] = [];
  const left = given.values();
  for (const word of left) {
    if (!word.startsWith('-')) {
      words.push(word);
      continue;
    }
    const kind = FLAGS[command][word];
    if (kind === undefined) return { problem: `unknown flag '${word}'`, command };
    if (flags.has(word)) return { problem: `the flag ${word} is given twice`, command };
    if (kind === 'switch') {
      flags.set(word, true);
      continue;
    }
    const value = left.next().value;
    const problem = valueProblem(word, kind, value);
    if (problem !== null) return { problem, command };
    flags.set(word, value ?? '');
  }
  return { arguments: { command, flags, words } };
}

export function readArguments(argv: string[]): Read {
  const [name, ...given] = argv;
  if (name === undefined) return { problem: `no command; the commands are ${LIST}`, command: null };
  const command = commandNamed(argv);
  if (command === null) return { problem: `unknown command '${name}'; the commands are ${LIST}`, command: null };
  return readWords(command, given);
}

// The command the program was started with, which an error names even when the other arguments are wrong.
export function commandNamed(argv: string[]): CommandName | null {
  return COMMANDS.find((known) => known === argv[0]) ?? null;
}

export function numberFlag(args: Arguments, flag: string): number | null {
  const value = args.flags.get(flag);
  return typeof value === 'string' ? Number(value) : null;
}

export function textFlag(args: Arguments, flag: string): string | null {
  const value = args.flags.get(flag);
  return typeof value === 'string' ? value : null;
}

export function noWords(args: Arguments): string | null {
  const word = args.words[0];
  return word === undefined ? null : `unexpected argument '${word}'; ${args.command} takes no arguments`;
}
