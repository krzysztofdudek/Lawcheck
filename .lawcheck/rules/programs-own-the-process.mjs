import { bare } from './lib/code.mjs';

const PROGRAMS = ['tool', 'runner', 'runner-unmoved', 'guard'];
const MEMBERS = ['stdout', 'stderr', 'stdin', 'argv', 'exit', 'exitCode', 'cwd', 'chdir', 'env', 'on', 'once', 'off', 'send'];
const MEMBER = new RegExp(String.raw`(?:(?<![\w$.])|(?<=\.\.\.))process\s*\??\.\s*(${MEMBERS.join('|')})(?![\w$])`, 'g');
const WHOLE = /(?<=(?:[=(,:?[]|\.\.\.|=>|\breturn)\s*)process(?=\s*(?:[;,)}\]]|as\b|$))/;
const CONSOLE = /(?<![\w$.])console\s*\??\.\s*\w+/;
const FROM_CONTEXT = 'take it from the context the program passes';
const IN_RESULT = "return the text in the command's result";
const FIXES = { env: FROM_CONTEXT, cwd: FROM_CONTEXT, argv: FROM_CONTEXT, stdout: IN_RESULT, stderr: IN_RESULT };

function problems(code) {
  const found = [...code.matchAll(MEMBER)].map(([, member]) => `uses process.${member} outside the programs; ${FIXES[member] ?? 'leave it to src/cli.ts'}`);
  if (WHOLE.test(code)) found.push('takes the whole process outside the programs; name the member it needs, or take it from the context the program passes');
  if (CONSOLE.test(code)) found.push(`uses console outside the programs; ${IN_RESULT}`);
  return found;
}

export function check({ files: [file] }) {
  if (PROGRAMS.includes(file.type)) return [];
  return file.lines.flatMap((text, index) => problems(bare(text)).map((message) => ({ line: index + 1, message })));
}
