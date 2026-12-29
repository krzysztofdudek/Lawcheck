import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  append,
  check,
  copySample,
  D,
  D_PATH,
  findingLines,
  git,
  GIT_ENV,
  inTemp,
  LAW,
  lawcheck,
  newRepository,
  NO_TODO,
  NOTHING_CHANGED,
  setRule,
  withSample,
  write,
} from './helpers.ts';
import { runInside } from '../harness/inside.ts';
import { startTool } from '../harness/tool.ts';
import type { Expect } from '../harness/tool.ts';

const BASE_NOPE = [
  'lawcheck: ERROR  1 error',
  '',
  "error[base-unreachable]  the base 'nope' names no commit here",
  '  why:  without its base a change cannot be told from debt',
  '',
  'next: pass --base with a branch or a commit that exists here',
  '',
].join('\n');

const NO_BASE = 'lawcheck: FAIL  1 error, 2 warnings in 8 files (no base: every file counts as changed)';

test('test 38: the base', async () => {
  await withSample(async (s) => {
    const nope = await check(s, '--base', 'nope');
    assert.equal(nope.stdout, BASE_NOPE);
    assert.equal(nope.code, 2);
    const fromEnv = await lawcheck(s, ['check'], { LAWCHECK_BASE: 'main' });
    assert.equal(fromEnv.stdout, NOTHING_CHANGED);
    assert.equal(fromEnv.code, 0);
    const flagFirst = await lawcheck(s, ['check', '--base', 'main'], { LAWCHECK_BASE: 'nope' });
    assert.equal(flagFirst.stdout, NOTHING_CHANGED);
    assert.equal(flagFirst.code, 0);
    git(s, 'checkout', '-q', '--orphan', 'lone');
    git(s, 'commit', '-q', '-m', 'lone');
    const lone = await check(s, '--base', 'main');
    assert.equal(lone.code, 2);
    assert.match(lone.stdout, /^error\[base-unreachable\]/m);
  });
  await withSample(async (s) => {
    git(s, 'checkout', '-q', 'main');
    append(s, 'src/core/price.ts', '// later\n');
    git(s, 'commit', '-q', '-am', 'later');
    git(s, 'checkout', '-q', 'work');
    const moved = await check(s, '--base', 'main');
    assert.equal(moved.stdout, NOTHING_CHANGED);
    assert.equal(moved.code, 0);
  });
});

test('test 39: no base', async () => {
  await withSample(async (s) => {
    const plain = await lawcheck(s, ['check']);
    assert.equal(plain.stdout.split('\n')[0], NO_BASE);
    assert.equal(plain.code, 1);
    const empty = await lawcheck(s, ['check'], { LAWCHECK_BASE: '' });
    assert.equal(empty.stdout.split('\n')[0], NO_BASE);
    assert.equal(empty.code, 1);
  });
  await inTemp(async (dir) => {
    const repo = join(dir, 'fresh');
    copySample(repo);
    git(repo, 'init', '-q', '-b', 'main');
    const plain = await lawcheck(repo, ['check']);
    assert.equal(plain.stdout.split('\n')[0], NO_BASE);
    assert.equal(plain.code, 1);
    const based = await check(repo, '--base', 'main');
    assert.equal(based.code, 2);
    assert.match(based.stdout, /^error\[base-unreachable\]/m);
  });
});

test('test 40: the base from origin/HEAD', async () => {
  await withSample(async (s, dir) => {
    git(s, 'checkout', '-q', 'main');
    git(dir, 'clone', '-q', s, 'clone');
    const clone = join(dir, 'clone');
    git(clone, 'checkout', '-q', '-b', 'work');
    const run = await lawcheck(clone, ['check']);
    assert.equal(run.stdout, 'lawcheck: PASS  nothing changed against origin/main\n');
  });
});

const DEBT = [
  ['src/core/price.ts', 2, 'library', 'no-console', 'writes to the terminal with console.log', 'Only the command layer writes to the terminal.'],
  ['src/core/tax.ts', 1, 'library', 'no-todo', 'TODO without an issue number', 'A TODO without an issue number gets forgotten.'],
  ['tools/release.mjs', 2, 'script', 'no-todo', 'TODO without an issue number', 'A TODO without an issue number gets forgotten.'],
].map(([file, line, type, rule, message, why]) => ({
  code: rule, rule, severity: 'warning', blocking: false, debt: true, scope: 'file', file, line, type, message, amount: null, before: null, why,
}));

test('test 41: JSON', async () => {
  await withSample(async (s) => {
    write(s, D_PATH, D);
    const run = await check(s, '--full', '--base', 'main', '--json');
    const expected = {
      schema: 'lawcheck-check/0',
      result: 'fail',
      scope: { mode: 'full', base: 'main', files: 1, law_changed: false, law: null },
      summary: { errors: 1, warnings: 1, debt: 3, not_read: 0, waivers: 1, unresolved: 0 },
      findings: [
        {
          code: 'no-console', rule: 'no-console', severity: 'error', blocking: true, debt: false, scope: 'file',
          file: 'src/core/discount.ts', line: 2, type: 'library',
          message: 'writes to the terminal with console.log',
          amount: null,
          before: null,
          why: 'Only the command layer writes to the terminal.',
        },
        {
          code: 'no-todo', rule: 'no-todo', severity: 'warning', blocking: false, debt: false, scope: 'file',
          file: 'src/core/discount.ts', line: 3, type: 'library',
          message: 'TODO without an issue number',
          amount: null,
          before: null,
          why: 'A TODO without an issue number gets forgotten.',
        },
        ...DEBT,
      ],
      waivers: [
        { file: 'src/core/discount.ts', line: 4, rule: 'no-console', debt: false, waived: 1, reason: 'the pricing team reads this warning until 2.0', added: true },
      ],
      unresolved: [],
      reviews: { missing: 0, calls_made: 0, passes_recorded: 0 },
      next: { command: null, text: 'fix src/core/discount.ts:2' },
    };
    assert.deepEqual(JSON.parse(run.stdout), expected);
    assert.equal(JSON.stringify(JSON.parse(run.stdout)), JSON.stringify(expected), 'the keys keep the order of docs/json.md');
    assert.ok(run.stdout.endsWith('}\n'));
    assert.equal(run.stdout, JSON.stringify(JSON.parse(run.stdout), null, 2) + '\n');
    assert.equal(run.code, 1);
  });
  await withSample(async (s) => {
    append(s, 'src/cli/main.ts', "console.log('done');\n");
    const run = await check(s, '--base', 'main', '--json');
    const document = JSON.parse(run.stdout);
    assert.equal(document.result, 'pass');
    assert.deepEqual(document.findings, []);
    assert.equal(document.next, null);
    assert.deepEqual(document.reviews, { missing: 0, calls_made: 0, passes_recorded: 0 });
    assert.equal(run.code, 0);
  });
});

test('test 42: not initialized, and no git', async () => {
  await inTemp(async (dir) => {
    git(dir, 'init', '-q');
    const run = await lawcheck(dir, ['check']);
    assert.equal(run.code, 2);
    assert.match(run.stdout, /^error\[not-initialized\]/m);
  });
  await inTemp(async (dir) => {
    copySample(join(dir, 'plain'));
    const run = await lawcheck(join(dir, 'plain'), ['check']);
    assert.equal(run.code, 2);
    assert.match(run.stdout, /^error\[no-git\]/m);
  });
  await withSample(async (s) => {
    const run = await lawcheck(s, ['check', '--base', 'main'], { PATH: '/nonexistent' });
    assert.equal(run.code, 2);
    assert.match(run.stdout, /^error\[no-git\]/m);
  });
});

test('test 43: usage', async () => {
  await withSample(async (s) => {
    const cases = [[], ['fix'], ['check', 'src', '--full'], ['check', '--base'], ['check', '--base=main'], ['check', '--full', '--full']];
    for (const args of cases) {
      const run = await lawcheck(s, args);
      assert.equal(run.code, 2, args.join(' '));
      assert.match(run.stdout, /^error\[usage\]/m, args.join(' '));
      if (args.length < 2) assert.match(run.stdout, /init, prime, check, explain, try, docs, doctor/, args.join(' '));
    }
    const jsonCases = [['check', '--base', '--json'], ['check', '--json', '--bogus'], ['check', '--bogus', '--json']];
    for (const args of jsonCases) {
      const run = await lawcheck(s, args);
      assert.equal(run.code, 2, args.join(' '));
      const document = JSON.parse(run.stdout);
      assert.equal(document.schema, 'lawcheck-error/1');
      assert.equal(document.errors[0].code, 'usage');
      assert.equal(document.errors[0].file, null);
      assert.equal(document.errors[0].line, null);
    }
  });
});

test('test 44: version and help', async () => {
  await inTemp(async (dir) => {
    const version = await lawcheck(dir, ['--version']);
    assert.equal(version.stdout, '0.2.0\n');
    assert.equal(version.code, 0);
    for (const [args, first] of [[['--help'], 'usage: lawcheck <command> [<arguments>] [--json]'], [['check', '--help'], 'usage: lawcheck check [--full] [--strict] [--base <ref>] [--law <folder> | --law-from <ref>] [--review [--again] [--max-calls <n>]] [--sarif <file>] [--json | --tap]']] as const) {
      const run = await lawcheck(dir, [...args]);
      assert.equal(run.stdout.split('\n')[0], first);
      assert.equal(run.code, 0);
    }
  });
});

test('test 1412: lawcheck check --help names what --base takes when it is left out, in the order the check takes it, and says that --law-from has no default', async () => {
  await inTemp(async (dir) => {
    const run = await lawcheck(dir, ['check', '--help']);
    assert.equal(run.code, 0);
    const lines = run.stdout.split('\n');
    assert.equal(lines.find((line) => line.startsWith('  --base ')), '  --base <ref>       the base of the change; else LAWCHECK_BASE, else a CI variable, else base in .lawcheck/config.yaml, else origin/HEAD');
    assert.equal(lines.find((line) => line.startsWith('  --law-from ')), '  --law-from <ref>   judge by the law of this commit, read from git; no default');
  });
});

test('test 45: at most 50 finding lines of warnings', async () => {
  await withSample(async (s) => {
    write(s, 'src/core/many.ts', '// TODO\n'.repeat(60));
    const plain = await check(s);
    const plainLines = plain.stdout.split('\n');
    assert.equal(findingLines(plain.stdout).length, 50);
    const last = plainLines.indexOf(findingLines(plain.stdout)[49]!);
    assert.equal(plainLines[last + 1], '... 10 more warnings (--json lists all)');
    const json = JSON.parse((await check(s, '--base', 'main', '--json')).stdout);
    assert.equal(json.findings.length, 60);
    const full = await check(s, '--full', '--base', 'main');
    const fullLines = full.stdout.split('\n');
    assert.equal(findingLines(full.stdout).length, 50);
    const fiftieth = fullLines.indexOf(findingLines(full.stdout)[49]!);
    assert.equal(fullLines[fiftieth + 1], '... 13 more warnings (--json lists all)');
    const heading = fullLines.indexOf('debt (not from this change): 3 findings in 3 files');
    assert.ok(heading > fiftieth, full.stdout);
    assert.ok(!/^\S+  (error|warning)\[/.test(fullLines[heading + 1] ?? ''), full.stdout);
  });
  await withSample(async (s) => {
    write(s, 'src/core/many.ts', '// TODO\n'.repeat(49));
    const run = await check(s, '--full', '--base', 'main');
    const out = run.stdout.split('\n');
    const found = findingLines(run.stdout);
    assert.equal(found.length, 50);
    assert.ok(found.slice(0, 49).every((line) => line.startsWith('src/core/many.ts:')));
    const heading = out.indexOf('debt (not from this change): 3 findings in 3 files');
    assert.ok(heading > out.indexOf(found[48]!));
    assert.equal(out[heading + 1], 'src/core/price.ts:2  warning[no-console]  writes to the terminal with console.log');
    assert.equal(out[heading + 2], '  why:  Only the command layer writes to the terminal.');
    assert.equal(out[heading + 3], '... 2 more warnings (--json lists all)');
  });
});

test('test 2560: every error is printed, and first, when warnings fill the 50 lines', async () => {
  await withSample(async (s) => {
    for (let i = 10; i < 70; i++) write(s, `src/cli/a${i}.ts`, '// TODO\n');
    write(s, 'src/core/zz.ts', 'console.log(1);\nconsole.log(2);\n');
    const run = await check(s);
    assert.equal(run.code, 1);
    const found = findingLines(run.stdout);
    assert.equal(found.length, 50);
    assert.deepEqual(found.slice(0, 2).map((line) => line.split('  ')[0]), ['src/core/zz.ts:1', 'src/core/zz.ts:2']);
    assert.match(run.stdout, /^\.\.\. 12 more warnings \(--json lists all\)$/m);
  });
});

test('test 2561: more than 50 errors are all printed, under --full with --strict too, and no warning is printed beside them', async () => {
  await withSample(async (s) => {
    write(s, 'src/core/many.ts', 'console.log(1);\n'.repeat(60));
    write(s, 'src/cli/todo.ts', '// TODO\n');
    const run = await check(s, '--full', '--strict', '--base', 'main');
    const found = findingLines(run.stdout);
    assert.equal(found.filter((line) => line.includes('  error[')).length, 61);
    assert.equal(found.filter((line) => line.includes('  warning[')).length, 0);
    assert.match(run.stdout, /^\.\.\. 3 more warnings \(--json lists all\)$/m);
  });
});

test('test 777: --strict fails on the debt that --full lists, as an error where the rule is enforced, and passes where there is none', async () => {
  await withSample(async (s) => {
    const full = await check(s, '--full', '--base', 'main');
    assert.equal(full.code, 0);
    assert.match(full.stdout, /^src\/core\/price\.ts:2  warning\[no-console\]/m);
    const strict = await check(s, '--strict', '--base', 'main');
    assert.equal(strict.code, 1);
    assert.equal(strict.stdout.split('\n')[0], 'lawcheck: FAIL  nothing changed against main, 1 error in debt');
    assert.match(strict.stdout, /^debt \(not from this change\): 3 findings in 3 files$/m);
    assert.match(strict.stdout, /^src\/core\/price\.ts:2  error\[no-console\]  writes to the terminal with console\.log$/m);
    assert.match(strict.stdout, /^src\/core\/tax\.ts:1  warning\[no-todo\]/m, 'an advisory rule stays a warning');
    assert.match(strict.stdout, /^next: fix src\/core\/price\.ts:2$/m);
    const json = JSON.parse((await check(s, '--strict', '--base', 'main', '--json')).stdout);
    assert.equal(json.result, 'fail');
    assert.equal(json.scope.mode, 'full');
    assert.deepEqual(json.summary, { errors: 0, warnings: 0, debt: 3, not_read: 0, waivers: 0, unresolved: 0 });
    assert.deepEqual(json.findings.filter((f: { blocking: boolean }) => f.blocking).map((f: { file: string; debt: boolean }) => [f.file, f.debt]), [['src/core/price.ts', true]]);
    assert.deepEqual(json.next, { command: null, text: 'fix src/core/price.ts:2' });
  });
  await withSample(
    async (s) => {
      const strict = await check(s, '--strict', '--base', 'main');
      assert.equal(strict.code, 0);
      assert.match(strict.stdout, /^debt \(not from this change\): 2 findings in 2 files$/m, 'advisory debt is listed and does not fail');
      assert.equal(strict.stdout.split('\n')[0], 'lawcheck: PASS  nothing changed against main');
    },
    { onMain: (s) => write(s, 'src/core/price.ts', 'export function price(net: number): number {\n  return net * 1.23;\n}\n') },
  );
  await withSample(async (s) => {
    for (const flags of [['--strict', 'src/core/price.ts'], ['src/core/price.ts', '--strict']]) {
      const named = await lawcheck(s, ['check', ...flags]);
      assert.equal(named.code, 2, flags.join(' '));
      assert.match(named.stdout, /error\[usage\]  a check of named files takes --law and --json alone/);
    }
  });
});

test('R-19: next.command of an error document is the command of a next line that is one command, and null where the line has other steps first', async () => {
  const nextOf = async (cwd: string, args: string[]) => JSON.parse((await lawcheck(cwd, [...args, '--json'])).stdout).next as { command: string | null; text: string };
  await withSample(async (s) => {
    assert.deepEqual(await nextOf(s, ['check', '--nosuch']), { command: 'lawcheck check --help', text: 'run lawcheck check as its usage line says: lawcheck check --help' });
    assert.deepEqual(await nextOf(s, ['init']), { command: 'lawcheck doctor', text: 'lawcheck doctor  (shows how the law here stands)' });
    assert.deepEqual(await nextOf(s, ['check', '--base', 'nosuch']), { command: null, text: 'pass --base with a branch or a commit that exists here' });
    write(s, 'pkg/.lawcheck/law.yaml', LAW);
    git(s, 'rm', '-q', '-r', '--cached', '.lawcheck');
    rmSync(join(s, '.lawcheck'), { recursive: true });
    git(s, 'add', '-A');
    git(s, 'commit', '-q', '-m', 'move the law');
    assert.deepEqual(await nextOf(s, ['check']), { command: null, text: 'cd pkg, where a law is, then run lawcheck check' });
  });
});

test('test 1606: each command started as a program gives the output, the standard error and the exit code it gives inside the process of the test, in text and in JSON, also where a rule prints and git lists more than 64 KB', async () => {
  const both = async (started: string, inside: string, args: string[], expect: Expect = {}) => {
    const runs = [await startTool(started, args, GIT_ENV, expect).ended, await runInside(inside, args, GIT_ENV, expect)];
    const [program, own] = runs.map(({ code, stdout, stderr }) => ({ code, stdout, stderr }));
    assert.deepEqual(program, own, args.join(' '));
    return program!;
  };
  await withSample(async (s) => {
    setRule(s, 'no-todo', `console.log('printed by the rule');\n${NO_TODO}`);
    write(s, D_PATH, D);
    for (let at = 100; at < 500; at++) write(s, `notes/${'a long name '.repeat(15)}${at}.md`, '# Note\n');
    assert.ok(git(s, 'ls-files', '--others').length > 64 * 1024);
    const prints = { stderr: /^printed by the rule\n/ };
    const commands: [string[], number, Expect?][] = [
      [['prime'], 0],
      [['check', '--base', 'main'], 1, prints],
      [['explain', '.'], 0],
      [['try', 'no-todo', D_PATH], 1, prints],
      [['docs', 'law'], 0],
      [['doctor', '--base', 'main'], 0],
    ];
    for (const [args, code, expect] of commands) {
      const ended = await Promise.all([[], ['--json']].map((more) => both(s, s, [...args, ...more], expect)));
      assert.deepEqual(ended.map((run) => run.code), [code, code], args.join(' '));
    }
  });
  await Promise.all([[], ['--json']].map((more) => inTemp(async (dir) => {
    const [started, inside] = ['a', 'b'].map((name) => newRepository(join(dir, name)));
    assert.equal((await both(started!, inside!, ['init', ...more])).code, 0);
  })));
});
