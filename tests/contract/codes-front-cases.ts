import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { copySample, D, D_PATH, E, E_PATH, F, F_PATH, git, LAW, makeCopy, makeR, makeSample, makeU, REVIEWER_CONFIG, REVIEWER_LAW, setRule, write } from '../acceptance/helpers.ts';
import { CHECK, CLEANUP, type Case, EXPLAIN, REVIEW, SIGNER_D, SIGNER_X, TRY, guarded, inS, installLaw, lawIn, withLaw } from './codes-kit.ts';

export const FRONT_CASES: Case[] = [
  { id: 'usage, docs, a topic that does not exist', code: 'usage', setup: (dir) => ({ cwd: makeSample(dir), argv: ['docs', 'codez'], exit: 2 }) },
  { id: 'usage, check', code: 'usage', setup: (dir) => ({ cwd: makeSample(dir), argv: ['check', '--nope'], exit: 2 }) },
  { id: 'usage, no command', code: 'usage', setup: (dir) => ({ cwd: makeSample(dir), argv: ['--nope'], exit: 2, leads: '--help' }) },
  {
    id: 'not-initialized, check',
    code: 'not-initialized',
    setup: (dir) => {
      const repo = lawIn(dir);
      return { cwd: repo, argv: ['check'], follow: { fix: () => installLaw(repo) } };
    },
  },
  {
    id: 'not-initialized, explain',
    code: 'not-initialized',
    setup: (dir) => {
      const repo = lawIn(dir);
      return { cwd: repo, argv: ['explain', 'README.md'], follow: { fix: () => installLaw(repo) } };
    },
  },
  {
    id: 'not-initialized, try',
    code: 'not-initialized',
    setup: (dir) => {
      const repo = lawIn(dir);
      return { cwd: repo, argv: ['try', 'no-console', 'README.md'], follow: { fix: () => installLaw(repo) } };
    },
  },
  { id: 'not-initialized, doctor', code: 'not-initialized', setup: (dir) => ({ cwd: lawIn(dir), argv: ['doctor'], report: 'doctor', leads: 'init' }) },
  {
    id: 'already-initialized',
    code: 'already-initialized',
    setup: (dir) => ({ cwd: makeSample(dir), argv: ['init'], leads: 'doctor' }),
  },
  {
    id: 'hook-in-the-way',
    code: 'hook-in-the-way',
    setup: (dir) => {
      const s = makeSample(dir);
      write(s, '.husky/pre-commit', 'npm test\n');
      return { cwd: s, argv: ['guard', 'commit'] };
    },
  },
  {
    id: 'no-git, check',
    code: 'no-git',
    setup: (dir) => {
      const plain = join(dir, 'plain');
      copySample(plain);
      return {
        cwd: plain,
        argv: ['check'],
        follow: {
          fix: () => {
            git(plain, 'init', '-q', '-b', 'main');
            git(plain, 'add', '-A');
            git(plain, 'commit', '-q', '-m', 'sample');
          },
        },
      };
    },
  },
  {
    id: 'no-git, git cannot read the work tree',
    code: 'no-git',
    setup: (dir) => {
      const s = makeSample(dir);
      writeFileSync(join(s, '.git/HEAD'), 'not a ref\n');
      return { cwd: s, argv: CHECK, follow: { fix: () => writeFileSync(join(s, '.git/HEAD'), 'ref: refs/heads/work\n') } };
    },
  },
  inS('law-invalid, check', 'law-invalid', CHECK, withLaw('lawcheck: 0.1.0\nrulez: {}\n')),
  inS('law-invalid, explain', 'law-invalid', EXPLAIN, withLaw('lawcheck: 0.1.0\nrulez: {}\n')),
  inS('law-invalid, try', 'law-invalid', TRY, withLaw('lawcheck: 0.1.0\nrulez: {}\n')),
  {
    id: 'law-invalid, check, law.yaml is a directory',
    code: 'law-invalid',
    setup: (dir) => {
      const repo = lawIn(dir);
      mkdirSync(join(repo, '.lawcheck/law.yaml'), { recursive: true });
      return {
        cwd: repo,
        argv: ['check'],
        follow: {
          fix: () => {
            rmSync(join(repo, '.lawcheck/law.yaml'), { recursive: true });
            installLaw(repo);
          },
        },
      };
    },
  },
  inS('config-invalid, check', 'config-invalid', CHECK, (s) => write(s, '.lawcheck/config.yaml', 'bogus: 1\n')),
  inS('config-invalid, explain', 'config-invalid', EXPLAIN, (s) => write(s, '.lawcheck/config.yaml', 'bogus: 1\n')),
  inS('rule-missing-file, check', 'rule-missing-file', CHECK, (s) => rmSync(join(s, '.lawcheck/rules/no-todo.mjs'))),
  inS('rule-missing-file, explain', 'rule-missing-file', EXPLAIN, (s) => rmSync(join(s, '.lawcheck/rules/no-todo.mjs'))),
  inS('rule-file-without-entry, check', 'rule-file-without-entry', CHECK, (s) => write(s, '.lawcheck/rules/extra.mjs', 'export function check() { return []; }\n')),
  inS('type-overlap, check', 'type-overlap', CHECK, withLaw(LAW + '  core:\n    paths: ["src/core/**"]\n')),
  inS('type-overlap, try', 'type-overlap', TRY, withLaw(LAW + '  core:\n    paths: ["src/core/**"]\n')),
  {
    id: 'base-unreachable, check',
    code: 'base-unreachable',
    setup: (dir) => ({ cwd: makeSample(dir), argv: ['check', '--base', 'nope'], follow: { supply: ['--base', 'main'] } }),
  },
  {
    id: 'law-from-unreachable, check',
    code: 'law-from-unreachable',
    setup: (dir) => ({ cwd: makeSample(dir), argv: ['check', '--base', 'main', '--law-from', 'nope'] }),
  },
  {
    id: 'law-from-packages, check',
    code: 'law-from-packages',
    setup: (dir) => {
      const cwd = makeSample(dir);
      write(cwd, '.lawcheck/node_modules/callpkg/index.js', 'export const CALL = /a^/;\n');
      return { cwd, argv: ['check', '--base', 'main', '--law-from', 'main'] };
    },
  },
  {
    id: 'base-unreachable, doctor',
    code: 'base-unreachable',
    setup: (dir) => ({ cwd: guarded(makeSample(dir)), argv: ['doctor', '--base', 'nope'], report: 'doctor', follow: { supply: ['--base', 'main'] } }),
  },
  {
    id: 'base-unreachable, shallow clone, base fetched at depth 1 and passed',
    code: 'base-unreachable',
    setup: (dir) => {
      const origin = makeSample(dir);
      git(dir, 'clone', '-q', '--depth', '1', '--branch', 'work', `file://${origin}`, 'clone');
      const clone = join(dir, 'clone');
      git(clone, 'fetch', '-q', '--depth', '1', 'origin', 'main');
      return { cwd: clone, argv: ['check', '--base', 'origin/main'], follow: { git: true } };
    },
  },
  {
    id: 'rule-crashed, check',
    code: 'rule-crashed',
    setup: (dir) => {
      const s = makeSample(dir);
      write(s, D_PATH, D);
      setRule(s, 'no-console', 'export function check() { throw new Error("broken"); }\n');
      return { cwd: s, argv: CHECK, follow: { fix: () => setRule(s, 'no-console', 'export function check() { return []; }\n') } };
    },
  },
  {
    id: 'rule-crashed, try',
    code: 'rule-crashed',
    setup: (dir) => {
      const s = makeSample(dir);
      setRule(s, 'no-console', 'export function check() { throw new Error("broken"); }\n');
      return { cwd: s, argv: TRY, follow: { fix: () => setRule(s, 'no-console', 'export function check() { return []; }\n') } };
    },
  },
  {
    id: 'rule-crashed, rule imports from above the root',
    code: 'rule-crashed',
    setup: (dir) => {
      const repo = makeSample(dir, { under: 'pkg', top: (top) => write(top, 'node_modules/hoisted/index.js', 'export default 1;\n') });
      write(repo, 'node_modules/hoisted/package.json', '{"name":"hoisted","type":"module","main":"index.js"}\n');
      write(repo, 'pkg/' + D_PATH, D);
      setRule(join(repo, 'pkg'), 'no-console', "import hoisted from 'hoisted';\nexport function check() { return hoisted === 1 ? [] : []; }\n");
      return { cwd: join(repo, 'pkg'), argv: CHECK, hint: '--allow-fs-read' };
    },
  },
  {
    id: 'parser-failed',
    code: 'parser-failed',
    setup: (dir) => {
      const u = makeU(dir);
      write(u, E_PATH, E);
      const copy = makeCopy();
      writeFileSync(join(copy.dir, 'dist', 'grammars', 'tree-sitter-typescript.wasm'), 'x');
      CLEANUP.push(copy.remove);
      return { cwd: u, argv: CHECK, cli: copy.cli };
    },
  },
  {
    id: 'reviewer-not-configured',
    code: 'reviewer-not-configured',
    setup: (dir, fake) => {
      const r = makeR(dir);
      write(r, F_PATH, F);
      rmSync(join(r, '.lawcheck/config.yaml'));
      return { cwd: r, argv: ['check', ...REVIEW], follow: { fix: () => write(r, '.lawcheck/config.yaml', REVIEWER_CONFIG), env: { LAWCHECK_REVIEWER_ENDPOINT: fake.url } } };
    },
  },
  {
    id: 'not-a-signer',
    code: 'not-a-signer',
    setup: (dir, fake) => {
      const r = makeR(dir, { onMain: (m) => write(m, '.lawcheck/law.yaml', `${REVIEWER_LAW}\nsigners:\n  alice: ${SIGNER_X}\n`) });
      write(r, F_PATH, F);
      return { cwd: r, argv: ['check', ...REVIEW], env: { LAWCHECK_REVIEWER_ENDPOINT: fake.url }, follow: { env: { LAWCHECK_SIGNING_KEY: SIGNER_D } } };
    },
  },
];
