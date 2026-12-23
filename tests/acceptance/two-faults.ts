import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withFake } from './fake-reviewer.ts';
import type { Fake, Recorded, Reply } from './fake-reviewer.ts';
import { atOnce, CLI, F, F_PATH, git, lawcheckAt, REVIEWER_LAW, withCopy, withR, write } from './helpers.ts';
import { sparse, textHead } from '../limits/support.ts';

// A fault of one step of a command, and what the command prints when this fault is the one it reports.
export interface Fault {
  name: string;
  law?: (text: string) => string;
  plant?: (r: string, env: NodeJS.ProcessEnv) => void | Promise<void>;
  // What the fault plants in the commit main, for a check by the law of that commit.
  main?: (r: string) => void;
  // A copy of the built tool in which the fault stands, and what that copy says on standard error.
  cli?: string;
  stderr?: RegExp;
  args?: string[];
  answer?: (request: Recorded, fake: Fake, r: string) => Reply | Promise<Reply> | null;
  // The lines of the result without its empty lines and its why lines; <fake> stands for the address of the reviewer and <dir> for the folder around the repository. A pattern stands for a line that holds words of git, which differ by file system.
  says: (string | RegExp)[];
  calls?: number;
}

// What stands under every pair of a chain, such as a companion that works. A fault may need it to be one: without a companion, try of a reviewer rule never looks at the links.
export type Setting = Pick<Fault, 'law' | 'plant' | 'main'>;

// The file of the reviewer sample that breaks clear-errors, without its waiver.
const PLAIN = F.replace('  // lawcheck-waive clear-errors -- the payment provider matches this exact text\n', '');

async function report(faults: Fault[], argv: (args: string[]) => string[], setting: Setting): Promise<void> {
  const [winner] = faults;
  // The fault of the earlier step is planted last, so it stands whatever the later one wrote.
  const planted: Setting[] = [setting, ...[...faults].reverse()];
  const plantLaw = (r: string) => write(r, '.lawcheck/law.yaml', planted.reduce((text, fault) => fault.law?.(text) ?? text, REVIEWER_LAW));
  const onMain = !planted.some((part) => part.main !== undefined) ? undefined : (r: string) => {
    plantLaw(r);
    write(r, 'docs/main.md', '# Main\n');
    for (const fault of planted) fault.main?.(r);
  };
  const name = faults.map((fault) => fault.name).join(' + ');
  await withFake(async (fake) => {
    await withR(async (r, dir) => {
      const env = { LAWCHECK_REVIEWER_ENDPOINT: fake.url };
      write(r, F_PATH, PLAIN);
      plantLaw(r);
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
      const cli = faults.find((fault) => fault.cli !== undefined)?.cli ?? CLI;
      const stderr = winner!.stderr;
      const result = await lawcheckAt(cli, r, argv(faults.flatMap((fault) => fault.args ?? [])), { env, expect: { writes: [/^\.lawcheck\/\.local(\/|$)/, '.lawcheck/verdicts'], ...(stderr === undefined ? {} : { stderr }) } });
      const says = winner!.says.map((line) => (typeof line === 'string' ? line.replace('<fake>', fake.url).replace('<dir>', dir) : line));
      const printed = result.stdout.split('\n').filter((line) => line !== '' && !line.startsWith('  why:  '));
      const lines = printed.map((line, at) => {
        const said = says[at];
        return said instanceof RegExp && said.test(line) ? said : line;
      });
      assert.deepEqual({ lines, code: result.code, calls: fake.requests.length - before }, { lines: says, code: 2, calls: winner!.calls ?? 0 }, name);
    }, { onMain });
  });
}

// Plants each fault together with the one of the next step, and the last alone. The earlier fault must be reported, and because each fault is the earlier one of the pair after, in the same setting, none stands here as a fault that would never have been reported.
export async function eachBeforeTheNext(faults: Fault[], argv: (args: string[]) => string[], setting: Setting = {}): Promise<void> {
  const pairs = faults.map((fault, at) => (at + 1 < faults.length ? [fault, faults[at + 1]!] : [fault]));
  await atOnce(pairs, 4, (pair) => pair.map((fault) => fault.name).join(' + '), (pair) => report(pair, argv, setting));
}

export const PAIR = '.lawcheck/rules/lib/spec-of.mjs';

// The same fault in the commit main, whose law judges the change.
export const inMain = (fault: Fault, says: Fault['says']): Fault => ({ ...fault, plant: undefined, main: fault.plant ?? (() => undefined), says });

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

const paired = (text: string) => (text.includes('    companion: ') ? text : text.replace('    context: ["docs/errors.md"]\n', `    context: ["docs/errors.md"]\n    companion: ${PAIR}\n`));
const writePair = (r: string) => write(r, PAIR, 'export function companion() {\n  return [];\n}\n');

export const withCompanion: Setting = { law: paired, plant: writePair };

// The law has no script rule, so only the companion needs the runner.
export const companionAlone: Setting = {
  law: (text) => paired(text).replace(/  no-console:\n(?:    .*\n)+  no-todo:\n(?:    .*\n)+/, '').replaceAll('    rules: [no-todo]\n', '').replace('[no-console, clear-errors]', '[clear-errors]'),
  plant: (r) => {
    for (const rule of ['no-console', 'no-todo']) rmSync(join(r, `.lawcheck/rules/${rule}.mjs`));
    writePair(r);
  },
};

export const companionThrows = (run: string): Fault => ({
  name: 'a companion that throws',
  law: paired,
  plant: (r) => write(r, PAIR, "export function companion() {\n  throw new Error('no pair');\n}\n"),
  says: ['lawcheck: ERROR  1 error', `${PAIR}  error[rule-crashed]  throws on ${F_PATH}: no pair`, `next: fix ${PAIR}, then run ${run}`],
});

// A file that a type takes and no run can read whole.
export const tooLargeToType = (run: string): Fault => ({
  name: 'a typed file too large to read',
  plant: (r) => sparse(r, 'src/core/big.ts', textHead('export const big = 1;\n'), 600_000_000),
  says: [
    'lawcheck: ERROR  1 error',
    'src/core/big.ts  error[file-too-large]  the file holds 600,000,000 bytes, more than the 536,870,888 a file read as text may hold',
    `next: make src/core/big.ts hold at most 536,870,888 bytes, or ask the user to leave it out of the types with a pattern that starts with ! in .lawcheck/law.yaml, then run ${run}`,
  ],
});

// Three faults that no repository holds on every system, or in the time of a test, so each stands in a copy of the built tool with one value of it changed. The steps and their order are those of the build.
async function withChanged<T>(file: string, find: string, replace: string, body: (cli: string) => Promise<T>): Promise<T> {
  return withCopy(async (copy) => {
    const path = join(copy.dir, 'dist', file);
    const built = readFileSync(path, 'utf8');
    assert.equal(built.split(find).length, 2, `dist/${file} holds ${find} once`);
    writeFileSync(path, built.replace(find, replace));
    return body(copy.cli);
  });
}

// Windows allows no folder whose name holds a *, so the copy takes the folder of a test for one.
export const withUnsupportedPath = (next: string, body: (fault: Fault) => Promise<void>): Promise<void> =>
  withChanged('adapters/rule-host/root.js', "path.includes('*')", "path.includes('lawcheck-test-')", (cli) =>
    body({
      name: 'a root the runner cannot guard',
      cli,
      says: [
        'lawcheck: ERROR  1 error',
        `error[path-unsupported]  the root ${join('<dir>', 's')} holds a *, which the runner of script rules reads as a wildcard, so a rule could read the folders beside it`,
        next,
      ],
    }),
  );

export const withBrokenRunner = (run: string, body: (fault: Fault) => Promise<void>): Promise<void> =>
  withChanged('adapters/processes/runner-program.js', "'--permission', ", "'--permission', '--no-such-flag', ", (cli) =>
    body({
      name: 'a runner that does not start',
      cli,
      stderr: /^(.*: bad option: --no-such-flag\r?\n)+$/,
      says: ['lawcheck: ERROR  1 error', /^error\[runner-failed\]  the runner of script rules did not start: .*bad option: --no-such-flag$/, `next: reinstall Lawcheck, then run ${run}`],
    }),
  );

// The rules of a run may take ten minutes together; in the copy they may take eight seconds, and the rule never ends.
export const withSlowRule = (run: string, { module, source, spinsOn }: { module: string; source: string; spinsOn: string }, body: (fault: Fault) => Promise<void>): Promise<void> =>
  withChanged('core/report/limits.js', 'RULES_RUN_MS = 600_000', 'RULES_RUN_MS = 8_000', (cli) =>
    body({
      name: 'a rule still running when the time of the rules is over',
      cli,
      plant: (r) => write(r, module, source),
      says: ['lawcheck: ERROR  1 error', `${module}  error[rules-too-slow]  had not finished on ${spinsOn} when the script rules of this run passed the 8 seconds they may take together`, `next: make the rules that took the time faster, or ask the user to narrow the types that list them, then run ${run}`],
    }),
  );
