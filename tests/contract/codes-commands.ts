import { readFileSync } from 'node:fs';
import { TOOL_COMMANDS, TOPICS, VALUE_FLAGS } from './codes-kit.ts';

export function documented(): { code: string; kind: string; why: string }[] {
  const page = readFileSync(new URL('../../docs/codes.md', import.meta.url), 'utf8');
  return page
    .split('\n')
    .filter((line) => /^\| `[a-z-]+` \|/.test(line))
    .map((row) => row.split(' | ').map((cell) => cell.replace(/^\| /, '').replace(/ \|$/, '')))
    .map((c) => ({ code: c[0]!.slice(1, -1), kind: c[1]!, why: c[3]! }));
}

export function nextLine(stdout: string): string | null {
  const found = stdout.split('\n').map((line) => line.trimStart()).filter((line) => line.startsWith('next: '));
  return found.length === 0 ? null : found[found.length - 1]!.slice('next: '.length);
}

export type Named = { commands: string[][]; base?: true } | { problem: string } | null;

export const PROSE = new Set(['as', 'inside', 'and', 'or', 'then', 'to', 'in', 'on', 'is', 'with', 'from', 'for']);

export const clean = (token: string): string => token.replace(/^[(),;:]+|[(),;:.]+$/g, '');

export const isTarget = (word: string, token: string): boolean => (word === 'docs' && TOPICS.includes(token)) || /[/*]|\.[a-z]+$/.test(token);

export function argvOf(word: string, tokens: string[], ran: string[]): string[] | { problem: string } {
  const argv = [word];
  let positional = true;
  for (let k = 0; k < tokens.length; k++) {
    const token = tokens[k]!;
    if (token === 'again' && argv.length === 1) return word === ran[0] ? [...ran] : { problem: `the line says to run lawcheck ${word} again, after lawcheck ${ran[0]}` };
    if (/^<.*>$/.test(token)) return { problem: `the line names a placeholder ${token}, which no one can run` };
    if (/^-{1,2}[A-Za-z][\w-]*$/.test(token)) {
      argv.push(token);
      positional = false;
      if (!VALUE_FLAGS.has(token)) continue;
      const value = tokens[++k];
      if (value === undefined || value.startsWith('-')) return { problem: `the flag ${token} in the line has no value` };
      argv.push(value);
    } else if (positional && isTarget(word, token)) argv.push(token);
    else positional = false;
  }
  return argv;
}

export function commandsNamed(line: string, ran: string[]): Named {
  const commands: string[][] = [];
  if (/\bthe same command\b/.test(line)) commands.push(ran);
  const found = [...line.matchAll(/(?<![\w./-])lawcheck(?: (\S+))?/g)].filter((m) => m[1] !== undefined);
  for (let i = 0; i < found.length; i++) {
    const m = found[i]!;
    const word = clean(m[1]!);
    if (PROSE.has(word)) continue;
    if (!word.startsWith('-') && !TOOL_COMMANDS.includes(word)) return { problem: `the line names the command "lawcheck ${word}", which is none of the seven` };
    const end = i + 1 < found.length ? found[i + 1]!.index! : line.length;
    const tokens = line.slice(m.index! + m[0].length, end).split(/\s+/).map(clean).filter((t) => t !== '');
    const argv = argvOf(word, tokens, ran);
    if (!Array.isArray(argv)) return argv;
    commands.push(argv);
  }
  if (commands.length > 0) return { commands };
  if (/^pass --base\b/.test(line)) return { commands: [ran], base: true };
  return null;
}

export function supplied(ran: string[], supply: string[]): string[] {
  const out = [...ran];
  for (let i = 0; i < supply.length; i += 2) {
    const at = out.indexOf(supply[i]!);
    if (at >= 0) out.splice(at, 2, supply[i]!, supply[i + 1]!);
    else out.push(supply[i]!, supply[i + 1]!);
  }
  return out;
}

export type Leads = (run: { code: number | null; stdout: string }, first: string) => string | null;

export const answers: Leads = (run, first) => ((run.code === 0 || run.code === 1) && /^lawcheck: (PASS|FAIL)  /.test(first) ? null : `no PASS or FAIL line, exit ${run.code}: ${first}`);

export const judges: Leads = (run, first) => ((run.code === 0 || run.code === 1) && !/^error\[/m.test(run.stdout) ? null : `an error, exit ${run.code}: ${first}`);

export const LEADS = new Map<string, Leads>([
  ['check', answers],
  ['doctor', answers],
  ['init', (run, first) => (run.code === 0 && /^lawcheck: created /m.test(run.stdout) ? null : `init created nothing, exit ${run.code}: ${first}`)],
  ['docs', (run, first) => (run.code === 0 && /^(# |lawcheck docs: )/.test(first) ? null : `no page, exit ${run.code}: ${first}`)],
  ['explain', judges],
  ['try', judges],
]);

// What a command that a next line names leads to: a check or a doctor answers with PASS or FAIL, init creates, docs prints a page, --help prints usage.
export function leadsTo(argv: string[], run: { code: number | null; stdout: string }): string | null {
  const first = run.stdout.split('\n')[0]!;
  const [command] = argv;
  if (argv.includes('--help') || command === '--help') return run.code === 0 && first.startsWith('usage: lawcheck') ? null : `no usage on standard output, exit ${run.code}`;
  const leads = LEADS.get(command!);
  return leads === undefined ? `no rule for what ${command} leads to` : leads(run, first);
}
