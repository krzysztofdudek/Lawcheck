import { hookScript, onlyWithLaw, pastedLines, toolCommand } from './hook-texts.js';
import type { Hook, Judged } from './hook-texts.js';
import { AZURE_BASE, githubWorkflow, GITLAB_BASE, LAWS, scriptOf } from './job-texts.js';
import type { Job } from './job-texts.js';
import { RUNNER_COMMANDS, RUNNERS } from './runners.js';

// The shapes that count as running the check, and no other: what guard writes and prints, what the pages show, and plain lines.
export type Place = Hook | 'ci';

const COMMAND = `(?:${[...RUNNERS.map((runner) => RUNNER_COMMANDS[runner].words.join(' ')), 'npx lawcheck', 'yarn lawcheck']
  .sort((a, b) => b.length - a.length)
  .join('|')})`;
// A base that is the commit itself judges nothing that a push or a pull request brings.
const BASE = `(?!["']?(?:HEAD|@))(?:'[^']*'|"[^"$\`\\\\]*"|[^\\s'"$;&|()<>\`\\\\]+)`;
const FOLDER = `('(?:[^']|'\\\\'')*'|[^\\s'"$;&|()<>\`\\\\]+)`;

const SENTINEL: Judged = { launcher: { command: '__CMD__', runner: 'global' }, base: '__BASE__', prefix: '' };
const PREFIXED: Judged = { ...SENTINEL, prefix: '__PREFIX__' };

function patternOf(line: string): RegExp {
  const escaped = line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // The hook of a folder for every repository asks for the law in quotes; the line that enters the folder says which it is.
  const quoted = escaped.replace("'__PREFIX__/", () => "'[^']*/");
  return new RegExp(`^${quoted.replaceAll('__CMD__', () => COMMAND).replaceAll('__BASE__', () => BASE).replaceAll('__PREFIX__', () => FOLDER)}$`);
}

// Blank lines and comments run nothing, so shapes are compared without them and without indentation.
export function codeLines(text: string): string[] {
  return text.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#'));
}

export interface Shape {
  lines: RegExp[];
  places: Place[];
  // Whether it leaves the shell in the folder of its law for what follows.
  moves: boolean;
  needsErrexit: boolean;
}

interface Kept {
  moves?: boolean;
  needsErrexit?: boolean;
}

function shape(lines: string[], places: Place[], { moves = false, needsErrexit = false }: Kept = {}): Shape {
  return { lines: codeLines(lines.join('\n')).filter((line) => line !== 'set -e').map(patternOf), places, moves, needsErrexit };
}

// The push hook of docs/ci.md, which checks each pushed ref against one base.
const PAGE_PUSH = [
  'while read -r local_ref local_sha remote_ref remote_sha; do',
  'case "$local_ref" in refs/tags/*) continue ;; esac',
  'case "$local_sha" in *[!0]*) ;; *) continue ;; esac',
  '__CMD__ check --base __BASE__ || exit 1',
  'done',
];

function hookShapes(): Shape[] {
  const both = [SENTINEL, PREFIXED].flatMap((judged) => (['pre-commit', 'pre-push'] as const).flatMap((hook) => {
    const pasted = pastedLines(hook, judged);
    return [
      shape(hookScript(hook, judged).split('\n'), [hook], { moves: judged.prefix !== '' }),
      shape(pasted, [hook]),
      shape(onlyWithLaw(judged.prefix, pasted), [hook]),
    ];
  }));
  return [...both, shape(PAGE_PUSH, ['pre-push'])];
}

// The step of the workflow and the script of the printed jobs, for each choice of law. A script of one line is a plain line.
function jobShapes(): Shape[] {
  return LAWS.flatMap((law) => {
    const job: Job = { law, launcher: SENTINEL.launcher, branch: 'main', prefix: '', install: [], installInLaw: false };
    const lines = githubWorkflow(job).split('\n');
    const scripts = [lines.slice(lines.indexOf('        run: |') + 1), scriptOf(job, GITLAB_BASE), scriptOf(job, AZURE_BASE)];
    return scripts.filter((script) => script.length > 1).map((script) => shape(script, ['ci'], { needsErrexit: true }));
  });
}

// The longest first, since the script for one law may begin as the script for both does.
export const SHAPES: Shape[] = [...hookShapes(), ...jobShapes()].sort((a, b) => b.lines.length - a.lines.length);

// The one command of a lefthook or pre-commit hook, as guard prints it.
export function toolPatterns(hook: Hook): RegExp[] {
  return [SENTINEL, PREFIXED].map((judged) => patternOf(toolCommand(hook, judged)));
}

const CHECK_FLAGS = `(?: (?:--full|--strict|--review|--again|--json|--tap)| (?:--base|--law-from) (${BASE}|["']?(?:HEAD|@)[^\\s'"]*["']?)| (?:--max-calls|--sarif) [\\w./-]+)*`;
// A line that runs the check and nothing else, with what it does on a failure.
export const CHECK_LINE = new RegExp(`^${COMMAND} check${CHECK_FLAGS}( \\|\\| exit(?: 1| \\$\\?))?$`);

// Whether the check of the line judges what a place is about to take: the commit itself is a base only before a commit.
export function judges(line: string, place: Place): boolean {
  return place === 'pre-commit' || !/--(base|law-from) ["']?(HEAD|@)/.test(line);
}

const NOT_PLAIN = new Set([
  'exit', 'exec', 'set', 'trap', 'cd', 'return', 'eval', 'source', '.', 'alias', 'function', 'if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'until',
  'case', 'esac', 'do', 'done', 'break', 'continue', 'kill', 'unset', 'export', 'readonly', 'shift', 'command', 'builtin', 'read', 'time',
]);
// Words and closed quotes without an expansion, then at most a way out on failure: no operator, no substitution, no line that goes on.
const PLAIN = /^(?:[^\s"'`$\\;&|()<>{}!]|"[^"`$\\]*"|'[^']*'|[ \t])+( \|\| exit(?: 1| \$\?)?)?( #.*)?$/;

// The comment at the end of a plain line.
export const commentless = (line: string): string => line.replace(/ +#[^"']*$/, '');

export function isPlain(line: string): boolean {
  const first = line.split(/\s/)[0] ?? '';
  return PLAIN.test(line) && !NOT_PLAIN.has(first) && !first.includes('=');
}
