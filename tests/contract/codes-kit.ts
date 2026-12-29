import { generateKeyPairSync } from 'node:crypto';
import { chmodSync, cpSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Fake } from '../acceptance/fake-reviewer.ts';
import { D, D_PATH, F, F_PATH, git, LAW, makeR, makeSample, newRepository, SAMPLE, write } from '../acceptance/helpers.ts';

export interface Pending {
  case: string;
  code: string;
  command: string;
  finding: string;
}

export const PENDING: Pending[] = JSON.parse(readFileSync(new URL('pending-next.json', import.meta.url), 'utf8'));

export const TOOL_COMMANDS = ['init', 'prime', 'check', 'explain', 'try', 'docs', 'doctor', 'guard'];

export const VALUE_FLAGS = new Set(['--base', '--max-calls', '--times', '--type', '--rule']);

export const TOPICS = readdirSync(new URL('../../docs/', import.meta.url)).map((f) => f.replace(/\.md$/, ''));

export const REVIEW = ['--review', '--base', 'main'];

export const CALL = 'lawcheck: 1 reviewer call to openai-compatible\n';

export const SIGNER = generateKeyPairSync('ed25519');

export const SIGNER_D = SIGNER.privateKey.export({ format: 'jwk' }).d!;

export const SIGNER_X = SIGNER.publicKey.export({ format: 'jwk' }).x!;

export interface Follow {
  fix?: () => void | Promise<void>;
  git?: boolean;
  supply?: string[];
  env?: NodeJS.ProcessEnv;
  cwd?: string;
}

export interface Ready {
  cwd: string;
  argv: string[];
  env?: NodeJS.ProcessEnv;
  cli?: string;
  stderr?: string | RegExp;
  node?: string[];
  exit?: number;
  first?: string;
  exact?: string[];
  report?: 'doctor';
  hint?: string;
  leads?: string;
  inProcess?: boolean;
  // The files of the work tree that the case's own programs write while the first run lasts.
  writes?: string[];
  // A line of standard error the run prints once it is under way; the run is then sent SIGTERM.
  stop?: RegExp;
  follow?: Follow;
}

export interface Case {
  id: string;
  code: string | null;
  setup(dir: string, fake: Fake): Promise<Ready> | Ready;
}

export const CLEANUP: (() => void)[] = [];

// A doctor case follows the last next line of the report, so a case about another row keeps the guard row quiet.
export function guarded(s: string): string {
  write(s, '.git/hooks/pre-commit', '#!/bin/sh\nlawcheck check || exit 1\n');
  chmodSync(join(s, '.git/hooks/pre-commit'), 0o755);
  return s;
}

export function repair(s: string): void {
  git(s, 'reset', '-q', '--hard');
  git(s, 'clean', '-fdq');
}

export function inS(id: string, code: string, argv: string[], damage: (s: string) => void): Case {
  return {
    id,
    code,
    setup: (dir) => {
      const s = makeSample(dir);
      damage(s);
      return { cwd: s, argv, follow: { fix: () => repair(s) } };
    },
  };
}

export const CHECK = ['check', '--base', 'main'];

export const EXPLAIN = ['explain', 'src/core/price.ts'];

export const TRY = ['try', 'no-console', 'src/core/price.ts'];

export const withLaw = (text: string) => (s: string) => write(s, '.lawcheck/law.yaml', text);

export const lawIn = (dir: string): string => {
  const repo = newRepository(dir);
  return repo;
};

export const installLaw = (repo: string): void => cpSync(join(SAMPLE, '.lawcheck'), join(repo, '.lawcheck'), { recursive: true });

export function reviewer(id: string, code: string, argv: string[], { arrange, follow }: { arrange: (r: string, fake: Fake) => Ready | void; follow: (r: string, fake: Fake) => Follow | undefined }): Case {
  return {
    id,
    code,
    setup: (dir, fake) => {
      const r = makeR(dir);
      write(r, F_PATH, F);
      const extra = arrange(r, fake) ?? {};
      return { cwd: r, argv, env: { LAWCHECK_REVIEWER_ENDPOINT: fake.url }, ...extra, follow: follow(r, fake) };
    },
  };
}

export const HELD = "export function check() { console.error('runner ' + process.pid); while (true) {} }\n";

export const MANY = 'export function check() { return Array.from({ length: 200001 }, () => ({ message: "m" })); }\n';

export const CS = (s: string) => write(s, '.lawcheck/law.yaml', `${LAW}  cs:\n    paths: ["cs/app/**"]\n    may_use: [cs]\n`);

export function bigDeclarations(s: string): void {
  let body = 'class C { void m() { int x = f(';
  while (body.length < 64 * 1024) body += 'a < b, ';
  write(s, 'cs/gen/Big.cs', body);
  write(s, 'cs/app/App.cs', 'class App { }\n');
}

// The Example of each waiver code on docs/codes.md is its finding with no other finding beside it.
export function alone(code: string, line: string, exit: number): Case {
  return {
    id: `${code}, alone in a file of one line`,
    code,
    setup: (dir) => {
      const s = makeSample(dir);
      write(s, 'src/core/shipping.ts', `${line}\n`);
      return { cwd: s, argv: CHECK, exit, exact: [`src/core/shipping.ts:1  ${exit === 1 ? 'error' : 'warning'}[${code}]`] };
    },
  };
}

export function waiver(code: string, line: string, first: string | null, place: string): Case {
  return {
    id: code,
    code,
    setup: (dir) => {
      const s = makeSample(dir);
      const lines = D.split('\n');
      lines.splice(1, 0, line);
      write(s, D_PATH, lines.join('\n'));
      return { cwd: s, argv: CHECK, exit: 1, ...(first === null ? {} : { first }), exact: [place] };
    },
  };
}
