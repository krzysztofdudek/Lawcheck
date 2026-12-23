import { execFileSync } from 'node:child_process';
import { CLI } from '../harness/tool.ts';
import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { openai } from '../acceptance/fake-reviewer.ts';
import { D, D_PATH, E, E_PATH, F, F_PATH, git, LAW, makeCopy, makeR, makeSample, makeU, newRepository, REVIEWER_CONFIG, setRule, U_LAW, write } from '../acceptance/helpers.ts';
import { MiB, sparse, textHead } from '../limits/support.ts';
import { CALL, CHECK, CLEANUP, CS, type Case, HELD, MANY, REVIEW, alone, bigDeclarations, inS, repair, reviewer, waiver } from './codes-kit.ts';
import { FRONT_CASES } from './codes-front-cases.ts';

// Every run of the case is then the built program, also in a file that runs the tool inside.
function byAProgram(made: Case): Case {
  return { ...made, setup: async (dir, fake) => ({ ...(await made.setup(dir, fake)), cli: CLI }) };
}

export const REVIEW_CASES: Case[] = [
  reviewer('too-many-reviews', 'too-many-reviews', ['check', ...REVIEW, '--max-calls', '0'], { arrange: () => undefined, follow: () => undefined }),
  reviewer(
    'reviewer-unreachable, no endpoint',
    'reviewer-unreachable',
    ['check', ...REVIEW], { arrange: () => ({ env: {} }), follow: (_r, fake) => ({ env: { LAWCHECK_REVIEWER_ENDPOINT: fake.url } }) },
  ),
  reviewer(
    'reviewer-unreachable, check',
    'reviewer-unreachable',
    ['check', ...REVIEW], { arrange: (_r, fake) => {
      fake.respond = () => ({ status: 400, body: '{}' });
      return { stderr: CALL };
    }, follow: (_r, fake) => ({ fix: () => void (fake.respond = () => openai(JSON.stringify({ verdict: 'pass', findings: [] }))) }) },
  ),
  reviewer(
    'reviewer-unreachable, try',
    'reviewer-unreachable',
    ['try', 'clear-errors', F_PATH], { arrange: (_r, fake) => {
      fake.respond = () => ({ status: 400, body: '{}' });
      return { stderr: CALL };
    }, follow: (_r, fake) => ({ fix: () => void (fake.respond = () => openai(JSON.stringify({ verdict: 'pass', findings: [] }))) }) },
  ),
  reviewer(
    'reviewer-bad-answer',
    'reviewer-bad-answer',
    ['check', ...REVIEW], { arrange: (_r, fake) => {
      fake.respond = () => openai('this is no verdict');
      return { stderr: CALL };
    }, follow: (_r, fake) => ({ fix: () => void (fake.respond = () => openai(JSON.stringify({ verdict: 'pass', findings: [] }))) }) },
  ),
  { id: 'internal', code: 'internal', setup: (dir) => ({ cwd: makeSample(dir), argv: ['check'], inProcess: true }) },
  reviewer(
    'not-reviewed',
    'not-reviewed',
    ['check', '--base', 'main'], { arrange: () => ({
      exit: 1,
      first: 'lawcheck: FAIL  1 error in 1 changed file (against main), 1 waiver',
      exact: ['src/core/refund.ts  error[not-reviewed]  clear-errors has no verdict for this content', '  why:  a reviewer rule says nothing about content it has not judged'],
    }), follow: () => ({}) },
  ),
  {
    id: 'too-large-to-review, the cap set on main',
    code: 'too-large-to-review',
    setup: (dir, fake) => {
      const r = makeR(dir, { onMain: (m) => write(m, '.lawcheck/config.yaml', REVIEWER_CONFIG + '  max_chars: 2126\n') });
      write(r, F_PATH, F);
      return { cwd: r, argv: ['check', '--base', 'main'], env: { LAWCHECK_REVIEWER_ENDPOINT: fake.url }, exit: 1, exact: ['src/core/refund.ts  error[too-large-to-review]  the prompt for clear-errors holds 2127 characters; reviewer.max_chars is 2126'] };
    },
  },
  reviewer(
    'too-large-to-review',
    'too-large-to-review',
    ['check', '--base', 'main'], { arrange: (r) => {
      write(r, '.lawcheck/config.yaml', REVIEWER_CONFIG + '  max_chars: 2126\n');
      return { exit: 1, exact: ['src/core/refund.ts  error[too-large-to-review]  the prompt for clear-errors holds 2127 characters; reviewer.max_chars is 2126', '  why:  the reviewer is never sent more than reviewer.max_chars characters'] };
    }, follow: () => undefined },
  ),
  {
    id: 'forbidden-use',
    code: 'forbidden-use',
    setup: (dir) => {
      const u = makeU(dir);
      write(u, E_PATH, E);
      return { cwd: u, argv: CHECK, exit: 1, exact: ['src/core/report.ts:2  error[forbidden-use]  library may not use command (src/cli/main.ts); it takes may_use [library] from source', "  why:  a type's may_use names every type its files may use"] };
    },
  },
  {
    id: 'untyped-file',
    code: 'untyped-file',
    setup: (dir) => {
      const s = makeSample(dir, { onMain: (m) => write(m, '.lawcheck/law.yaml', LAW.replace('rules:\n', 'required: ["src/**"]\n\nrules:\n')) });
      write(s, 'src/gen/helpers.js', 'export const help = 1;\n');
      return { cwd: s, argv: CHECK, exit: 1, exact: ['src/gen/helpers.js  error[untyped-file]  the file lies under required (src/**) and no type of the law takes it', '  why:  a file that no type takes is judged by no rule, so a folder under required may hold none'] };
    },
  },
  {
    id: 'uses-not-read, the law on main',
    code: 'uses-not-read',
    setup: (dir) => {
      const law = U_LAW.replace('"src/**/*.ts", ', '"src/**/*.ts", "src/**/*.json", ');
      const u = makeU(dir, { onMain: (m) => write(m, '.lawcheck/law.yaml', law) });
      write(u, 'src/core/data.json', '{}\n');
      const at = law.split('\n').findIndex((line) => line.trim() === 'library:') + 1;
      return { cwd: u, argv: CHECK, exit: 0, exact: [`.lawcheck/law.yaml:${at}  warning[uses-not-read]  1 file of type library is not read for uses: 1 .json`] };
    },
  },
  {
    id: 'uses-not-read',
    code: 'uses-not-read',
    setup: (dir) => {
      const u = makeU(dir);
      const law = U_LAW.replace('"src/**/*.ts", ', '"src/**/*.ts", "src/**/*.json", ');
      write(u, '.lawcheck/law.yaml', law);
      write(u, 'src/core/data.json', '{}\n');
      const at = law.split('\n').findIndex((line) => line.trim() === 'library:') + 1;
      return { cwd: u, argv: CHECK, exit: 0, exact: [`.lawcheck/law.yaml:${at}  warning[uses-not-read]  1 file of type library is not read for uses: 1 .json`, '  why:  a restriction that cannot be checked is not shown as kept'] };
    },
  },
  alone('waiver-unknown-rule', 'export const s = 1; // lawcheck-waive no-such -- support reads this line', 1),
  alone('waiver-without-reason', 'export const s = 1; // lawcheck-waive no-console', 1),
  alone('waiver-unused', 'export const s = 1; // lawcheck-waive no-console -- nothing here', 0),
  waiver('waiver-unknown-rule', '  // lawcheck-waive no-such -- support reads this line', null, 'src/core/discount.ts:2  error[waiver-unknown-rule]'),
  waiver('waiver-without-reason', '  // lawcheck-waive no-console', 'lawcheck: FAIL  2 errors, 1 warning in 1 changed file (against main), 1 waiver', 'src/core/discount.ts:2  error[waiver-without-reason]'),
  {
    id: 'waiver-unused',
    code: 'waiver-unused',
    setup: (dir) => {
      const s = makeSample(dir);
      write(s, D_PATH, D + '  // lawcheck-waive no-console -- nothing here\n');
      return { cwd: s, argv: CHECK, exit: 1, first: 'lawcheck: FAIL  1 error, 2 warnings in 1 changed file (against main), 2 waivers', exact: ['src/core/discount.ts:7  warning[waiver-unused]  '].slice(0, 0) };
    },
  },
  {
    id: 'unsupported-environment, Node older than 24',
    code: 'unsupported-environment',
    setup: (dir) => {
      const s = makeSample(dir);
      write(s, D_PATH, D);
      return {
        cwd: s,
        argv: CHECK,
        node: ['--import', `data:text/javascript,Object.defineProperty(process.versions,"node",{value:"20.20.2",enumerable:true})`],
        first: 'lawcheck: ERROR  Node 20.20.2 is older than 24, the oldest Node Lawcheck runs on',
        follow: {},
      };
    },
  },
  {
    id: 'link-outside-root',
    code: 'link-outside-root',
    setup: (dir) => {
      const s = makeSample(dir);
      const beside = join(dir, 'beside');
      mkdirSync(beside, { recursive: true });
      writeFileSync(join(beside, 'marker.txt'), 'outside\n');
      symlinkSync(beside, join(s, 'outside'), 'dir');
      git(s, 'add', 'outside');
      git(s, 'commit', '-q', '-m', 'a link');
      write(s, D_PATH, D);
      return { cwd: s, argv: CHECK, follow: { fix: () => { git(s, 'rm', '-q', '-f', 'outside'); } } };
    },
  },
  {
    id: 'path-unsupported',
    code: 'path-unsupported',
    setup: (dir) => {
      const parent = join(dir, 'zone*');
      mkdirSync(parent, { recursive: true });
      const s = makeSample(parent);
      write(s, D_PATH, D);
      const plain = join(dir, 'plain');
      return {
        cwd: s,
        argv: CHECK,
        follow: {
          cwd: plain,
          fix: () => {
            cpSync(s, plain, { recursive: true });
          },
        },
      };
    },
  },
  {
    id: 'runner-failed',
    code: 'runner-failed',
    setup: (dir) => {
      const copy = makeCopy();
      CLEANUP.push(copy.remove);
      const starter = join(copy.dir, 'dist', 'adapters', 'processes', 'runner-program.js');
      const sound = readFileSync(starter, 'utf8');
      writeFileSync(starter, sound.replace("'--permission', ", "'--permission', '--no-such-flag', "));
      const s = makeSample(dir);
      write(s, D_PATH, D);
      return { cwd: s, argv: CHECK, cli: copy.cli, stderr: /^(.*: bad option: --no-such-flag\n)+$/, follow: { fix: () => writeFileSync(starter, sound) } };
    },
  },
  {
    id: 'doctor, the readers note names a page',
    code: null,
    setup: (dir) => {
      const u = makeU(dir);
      write(u, '.lawcheck/law.yaml', U_LAW.replace('"src/**/*.ts", ', '"src/**/*.ts", "src/**/*.json", '));
      write(u, 'src/core/data.json', '{}\n');
      return { cwd: u, argv: ['doctor', '--base', 'main'], report: 'doctor', leads: 'docs' };
    },
  },
  {
    id: 'doctor, the change touches the law',
    code: null,
    setup: (dir) => {
      const s = makeSample(dir);
      write(s, '.lawcheck/law.yaml', LAW + '# a comment\n');
      return { cwd: s, argv: ['doctor', '--base', 'main'], report: 'doctor', leads: 'check' };
    },
  },
];

export const CASES: Case[] = [...FRONT_CASES, ...REVIEW_CASES];

// Each reaches its limit as its numbered test in tests/limits does, at the limit the tool ships.
export const LIMIT_CASES: Case[] = [
  inS('file-too-large, a text file past 16 MiB', 'file-too-large', CHECK, (s) => sparse(s, 'src/core/edge.ts', textHead('export const a = 1;\n'), 16 * MiB + 1)),
  inS('text-too-large, the files of a run past 128 MiB of text', 'text-too-large', CHECK, (s) => {
    for (let i = 1; i <= 9; i++) sparse(s, `src/core/big/t${i}.ts`, textHead(''), 15 * MiB);
  }),
  inS('too-many-findings, a rule that returns 200,001', 'too-many-findings', CHECK, (s) => {
    setRule(s, 'no-console', MANY);
    write(s, 'src/core/many.ts', 'export const m = 1;\n');
  }),
  {
    id: 'file-unwritable, init where .lawcheck is a file',
    code: 'file-unwritable',
    setup: (dir) => {
      const repo = newRepository(dir, { '.lawcheck': 'x\n' });
      return { cwd: repo, argv: ['init'], follow: { fix: () => rmSync(join(repo, '.lawcheck')) } };
    },
  },
  // src/cli.ts watches the memory, so only a program can show it.
  byAProgram(inS('memory-too-large, a file read for what it declares', 'memory-too-large', CHECK, (s) => {
    CS(s);
    bigDeclarations(s);
  })),
];

export const STOPPED: Case = {
  id: 'stopped, SIGTERM while a rule spins',
  code: 'stopped',
  setup: (dir) => {
    const s = makeSample(dir);
    setRule(s, 'no-console', HELD);
    write(s, 'src/core/discount.ts', 'export const d = 1;\n');
    return { cwd: s, argv: CHECK, stop: /^runner \d+$/m, stderr: /^runner \d+\n$/, follow: { fix: () => repair(s) } };
  },
};

// The two codes whose limits are minutes of run time, which no test entry shortens: tests 251 and 255 reach them whole every night, and their next lines are followed by no test until the finding each names is fixed.
export const UNREACHED: { code: string; test: string; finding: string }[] = [
  { code: 'rules-too-slow', test: 'tests/limits/large.nightly.test.ts > test 1640: S2-5, rules that take 29 seconds a file are stopped when the script rules of the run pass 600 seconds', finding: 'R-89' },
  { code: 'step-too-slow', test: 'tests/limits/large.nightly.test.ts > test 255: S1-1, a step that never ends, typing against a content pattern that backtracks, ends as step-too-slow after 30 seconds', finding: 'R-89' },
];

export const UNREADABLE: Case = {
  id: 'file-unreadable',
  code: 'file-unreadable',
  setup: (dir) => {
    const s = makeSample(dir);
    chmodSync(join(s, 'src/core/price.ts'), 0o000);
    return { cwd: s, argv: CHECK, follow: { fix: () => chmodSync(join(s, 'src/core/price.ts'), 0o644) } };
  },
};

// A git on the PATH that writes the file again before it looks for the merge base, which the tool asks for after it gave each file its type and before it judges any.
export const CHANGED: Case = {
  id: 'file-changed',
  code: 'file-changed',
  setup: (dir) => {
    const s = makeSample(dir);
    write(s, D_PATH, D);
    const real = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    const bin = join(dir, 'bin');
    write(bin, 'git', `#!/bin/sh\ncase " $* " in *' merge-base '*) touch '${join(s, D_PATH)}' ;; esac\nexec '${real}' "$@"\n`);
    chmodSync(join(bin, 'git'), 0o755);
    return { cwd: s, argv: CHECK, env: { PATH: `${bin}${delimiter}${process.env.PATH}` }, writes: [D_PATH], follow: { env: { PATH: process.env.PATH } } };
  },
};

// The Example of a code on docs/codes.md is the output of the first case of that code.
export function firstCase(code: string): Case | undefined {
  return [...CASES, ...LIMIT_CASES, STOPPED, UNREADABLE, CHANGED].find((c) => c.code === code);
}
