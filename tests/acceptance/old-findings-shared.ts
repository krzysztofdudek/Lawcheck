import assert from 'node:assert/strict';
import { check, findingLines, git, inTemp, newRepository, write } from './helpers.ts';
import type { Run } from './helpers.ts';

export type Files = Record<string, string>;

export const lawOf = (rules: Record<string, string>, types: string): string => {
  const list = Object.entries(rules).map(([id, more]) => `  ${id}:\n    why: It holds.\n${more}`);
  return `lawcheck: 0.1.0\nrules:\n${list.join('')}types:\n${types}`;
};

export const typeOf = (id: string, paths: string, rules: string[], more = ''): string =>
  `  ${id}:\n    paths: ["${paths}"]\n    rules: [${rules.join(', ')}]\n${more}`;

export const rulePath = (id: string): string => `.lawcheck/rules/${id}.mjs`;

// Finds each line that holds the word.
export const word = (name: string): string =>
  `export function check({ files: [file] }) {\n  return file.lines.flatMap((text, at) => (text.includes('${name}') ? [{ line: at + 1, message: 'holds ${name}' }] : []));\n}\n`;

// One type over src/ with one rule on the word foo.
export const FOO: Files = { '.lawcheck/law.yaml': lawOf({ 'no-foo': '' }, typeOf('code', 'src/**', ['no-foo'])), [rulePath('no-foo')]: word('foo') };

export const lines = (...of: string[]): string => `${of.join('\n')}\n`;

// A repository whose main holds the files, with the branch of the change checked out.
export async function onBranch(files: Files, body: (repo: string) => Promise<void>): Promise<void> {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, files);
    git(repo, 'checkout', '-q', '-b', 'work');
    await body(repo);
  });
}

export function put(repo: string, files: Files): void {
  for (const [path, content] of Object.entries(files)) write(repo, path, content);
}

export const errorsOf = (run: Run): string[] => findingLines(run.stdout).filter((line) => line.includes('  error['));

export const notesOf = (run: Run): string[] => run.stdout.split('\n').filter((line) => line.startsWith('note: '));

export const headOf = (run: Run): string => run.stdout.split('\n')[0]!;

interface Counted {
  findings: { file: string; line?: number; code: string; severity: string; debt: boolean; message: string; amount: number | null; before: number | null }[];
  summary: { errors: number; warnings: number; debt: number };
}

// The change and every file have to say the same of the files of the change.
export async function bothWays(repo: string): Promise<{ change: Counted; code: number | null }> {
  const change = await check(repo, '--base', 'main', '--json');
  const full = await check(repo, '--full', '--base', 'main', '--json');
  const [a, b]: Counted[] = [JSON.parse(change.stdout), JSON.parse(full.stdout)];
  const files = new Set(a!.findings.map(({ file }) => file));
  assert.deepEqual(a!.findings, b!.findings.filter(({ file }) => files.has(file)));
  assert.equal(change.code, full.code);
  return { change: a!, code: change.code };
}

// The example of docs/change.md.
export const EXAMPLE = {
  '.lawcheck/law.yaml': `lawcheck: 0.1.0
rules:
  functions-stay-small:
    why: A function read whole is changed safely.
  named-numbers:
    why: A number without a name hides what it counts.
types:
  orders:
    paths: ["src/orders/**"]
    rules: [functions-stay-small, named-numbers]
`,
  [rulePath('functions-stay-small')]: `export async function check({ files: [file] }) {
  const { root } = await file.tree();
  return root.children.filter(({ type }) => type === 'function_declaration').flatMap(({ line, start, end }) => {
    const text = file.text.slice(start, end);
    const amount = text.split('\\n').length;
    return amount > 60 ? [{ line, amount, message: \`the function \${/function (\\w+)/.exec(text)[1]} holds {amount} lines, and 60 may stand\` }] : [];
  });
}
`,
  [rulePath('named-numbers')]: "export function check({ files: [file] }) {\n  return file.lines.flatMap((text, at) => (/wait\\(\\d+\\)/.test(text) ? [{ line: at + 1, message: 'uses a number without a name' }] : []));\n}\n",
};

// The function starts on line 10, and the numbers stand from line 38 on.
export function parse(length: number, numbers: number, name = 'step'): string {
  const body = Array.from({ length: length - 2 }, (_, at) => (at >= 27 && at < 27 + numbers ? `  wait(${at});` : `  ${name}${at}();`));
  return lines(...Array.from({ length: 9 }, (_, at) => `// line ${at + 1}`), 'function parse() {', ...body, '}');
}

export const PARSE = 'src/orders/parse.ts';
