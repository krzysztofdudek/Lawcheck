import assert from 'node:assert/strict';
import { mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { withFake } from './fake-reviewer.ts';
import type { Fake, Recorded, Reply } from './fake-reviewer.ts';
import { atOnce, F, F_PATH, git, lawcheck, REVIEWER_LAW, withR, write } from './helpers.ts';

// A fault of one step of a command, and what the command prints when this fault is the one it reports.
export interface Fault {
  name: string;
  law?: (text: string) => string;
  plant?: (r: string, env: NodeJS.ProcessEnv) => void | Promise<void>;
  args?: string[];
  answer?: (request: Recorded, fake: Fake, r: string) => Reply | Promise<Reply> | null;
  // The lines of the result without its empty lines and its why lines; <fake> stands for the address of the reviewer and <dir> for the folder around the repository. A pattern stands for a line that holds words of git, which differ by file system.
  says: (string | RegExp)[];
  calls?: number;
}

// The file of the reviewer sample that breaks clear-errors, without its waiver.
const PLAIN = F.replace('  // lawcheck-waive clear-errors -- the payment provider matches this exact text\n', '');

async function report(faults: Fault[], argv: (args: string[]) => string[]): Promise<void> {
  const [winner] = faults;
  const name = faults.map((fault) => fault.name).join(' + ');
  await withFake(async (fake) => {
    await withR(async (r, dir) => {
      const env = { LAWCHECK_REVIEWER_ENDPOINT: fake.url };
      write(r, F_PATH, PLAIN);
      // The fault of the earlier step is planted last, so it stands whatever the later one wrote.
      const planted = [...faults].reverse();
      write(r, '.lawcheck/law.yaml', planted.reduce((text, fault) => fault.law?.(text) ?? text, REVIEWER_LAW));
      for (const fault of planted) await fault.plant?.(r, env);
      const before = fake.requests.length;
      const usual = fake.respond;
      fake.respond = async (request) => {
        for (const fault of faults) {
          const reply = await fault.answer?.(request, fake, r);
          if (reply != null) return reply;
        }
        return usual(request, fake);
      };
      const result = await lawcheck(r, argv(faults.flatMap((fault) => fault.args ?? [])), env, [], { writes: [/^\.lawcheck\/\.local(\/|$)/] });
      const says = winner!.says.map((line) => (typeof line === 'string' ? line.replace('<fake>', fake.url).replace('<dir>', dir) : line));
      const printed = result.stdout.split('\n').filter((line) => line !== '' && !line.startsWith('  why:  '));
      const lines = printed.map((line, at) => {
        const said = says[at];
        return said instanceof RegExp && said.test(line) ? said : line;
      });
      assert.deepEqual({ lines, code: result.code, calls: fake.requests.length - before }, { lines: says, code: 2, calls: winner!.calls ?? 0 }, name);
    });
  });
}

// Plants each fault together with the one of the next step, and the last alone. The earlier fault must be reported, and because each fault is the earlier one of the pair after, none stands here as a fault that would never have been reported.
export async function eachBeforeTheNext(faults: Fault[], argv: (args: string[]) => string[]): Promise<void> {
  const pairs = faults.map((fault, at) => (at + 1 < faults.length ? [fault, faults[at + 1]!] : [fault]));
  await atOnce(pairs, 4, (pair) => pair.map((fault) => fault.name).join(' + '), (pair) => report(pair, argv));
}

export const PAIR = '.lawcheck/rules/lib/spec-of.mjs';

// The faults both commands can meet. A next line names the command to run again, which each command gives.
export const noLaw = (run: string): Fault => ({
  name: 'no law',
  plant: (r) => rmSync(join(r, '.lawcheck'), { recursive: true }),
  says: ['lawcheck: ERROR  1 error', 'error[not-initialized]  no .lawcheck/law.yaml in this directory or any above it', `next: write .lawcheck/law.yaml at the root of the code to check, then run ${run}`],
});

export const noGit = (run: string): Fault => ({
  name: 'no git',
  plant: (r) => rmSync(join(r, '.git'), { recursive: true }),
  says: ['lawcheck: ERROR  1 error', /^error\[no-git\]  git does not see a work tree here: fatal: not a git repository /, `next: run ${run.replace(/ again$/, '')} inside a git work tree, with git on the PATH`],
});

export const badLaw = (run: string): Fault => ({
  name: 'a law with an unknown key',
  law: () => 'lawcheck: 0.1.0\nrulez:\n',
  says: ['lawcheck: ERROR  1 error', ".lawcheck/law.yaml:2  error[law-invalid]  unknown key 'rulez' at the top of the law (did you mean 'rules'?)", `next: fix .lawcheck/law.yaml, then run ${run}`],
});

export const badConfig = (run: string): Fault => ({
  name: 'a config with an unknown key',
  plant: (r) => write(r, '.lawcheck/config.yaml', 'reviewr:\n'),
  says: ['lawcheck: ERROR  1 error', ".lawcheck/config.yaml:1  error[config-invalid]  unknown key 'reviewr' at the top of the config (did you mean 'reviewer'?)", `next: ask the user to fix .lawcheck/config.yaml, then run ${run}`],
});

export const noRuleFile = (run: string): Fault => ({
  name: 'a rule with no file',
  plant: (r) => rmSync(join(r, '.lawcheck/rules/no-todo.mjs')),
  says: [
    'lawcheck: ERROR  1 error',
    ".lawcheck/law.yaml:6  error[rule-missing-file]  the rule 'no-todo' has neither .lawcheck/rules/no-todo.mjs nor .lawcheck/rules/no-todo.md",
    `next: ask the user to write the rule files the law names or to take their rules out of the law, then run ${run}`,
  ],
});

export const overlap = (run: string): Fault => ({
  name: 'a file of two types',
  law: (text) => `${text}  twin:\n    paths: ["src/core/r*.ts"]\n`,
  says: [
    'lawcheck: ERROR  1 error',
    `${F_PATH}  error[type-overlap]  the file matches the types 'source' and 'twin' of one level`,
    `next: narrow the paths or content of the types that overlap in .lawcheck/law.yaml, then run ${run}`,
  ],
});

export const linkOutside = (run: string): Fault => ({
  name: 'a link that leads outside',
  plant: (r) => {
    const beside = join(r, '..', 'beside');
    mkdirSync(beside);
    symlinkSync(beside, join(r, 'outside'), 'dir');
    git(r, 'add', 'outside');
  },
  says: [
    'lawcheck: ERROR  1 error',
    `outside  error[link-outside-root]  the link leads to ${join('<dir>', 'beside')}, outside the git work tree and Lawcheck's folder, and a script rule could read through it`,
    `next: remove the link outside, or let it lead inside the work tree, then run ${run}`,
  ],
});

export const companionThrows = (run: string): Fault => ({
  name: 'a companion that throws',
  law: (text) => text.replace('    context: ["docs/errors.md"]\n', `    context: ["docs/errors.md"]\n    companion: ${PAIR}\n`),
  plant: (r) => write(r, PAIR, "export function companion() {\n  throw new Error('no pair');\n}\n"),
  says: ['lawcheck: ERROR  1 error', `${PAIR}  error[rule-crashed]  throws on ${F_PATH}: no pair`, `next: fix ${PAIR}, then run ${run}`],
});
