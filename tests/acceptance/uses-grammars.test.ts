import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { E, E_PATH, inTemp, lawcheck, lawcheckAt, newRepository, withCopy, withSample, withU, write } from './helpers.ts';
import { TEST81 } from './uses-bench.ts';

test('test 89: no grammar is loaded where no list reaches, and only the grammars a run parses', async () => {
  await withCopy(async (copy) => {
    rmSync(join(copy.dir, 'dist', 'grammars'), { recursive: true, force: true });
    await withSample(async (s) => {
      write(s, E_PATH, E);
      const run = await lawcheckAt(copy.cli, s, ['check', '--base', 'main']);
      assert.equal(run.stdout, 'lawcheck: PASS  1 changed file (against main)\n');
      assert.equal(run.code, 0);
    });
  });
  await withCopy(async (copy) => {
    writeFileSync(join(copy.dir, 'dist', 'grammars', 'tree-sitter-ruby.wasm'), 'x');
    await withU(async (u) => {
      write(u, E_PATH, E);
      const run = await lawcheckAt(copy.cli, u, ['check', '--base', 'main']);
      assert.equal(run.stdout, TEST81);
      assert.equal(run.code, 1);
    });
  });
});

test('test 90: a grammar that cannot be loaded stops the run', async () => {
  for (const damage of ['one byte', 'removed']) {
    await withCopy(async (copy) => {
      const grammar = join(copy.dir, 'dist', 'grammars', 'tree-sitter-typescript.wasm');
      if (damage === 'one byte') writeFileSync(grammar, 'x');
      else rmSync(grammar);
      await withU(async (u) => {
        write(u, E_PATH, E);
        const run = await lawcheckAt(copy.cli, u, ['check', '--base', 'main']);
        const lines = run.stdout.split('\n');
        assert.equal(lines[0], 'lawcheck: ERROR  1 error', `${damage}\n${run.stdout}`);
        assert.ok(lines.some((line) => line.startsWith('error[parser-failed]  the grammar of typescript cannot be loaded: ')), `${damage}\n${run.stdout}`);
        assert.ok(run.stdout.endsWith('\nnext: reinstall Lawcheck; a grammar it ships cannot be loaded\n'), `${damage}\n${run.stdout}`);
        assert.equal(run.code, 2, damage);
      });
    });
  }
});

test('S8-7: a missing grammar is named by its file and folder, and no line sends the user to a build only Lawcheck\'s developers run', async () => {
  await withCopy(async (copy) => {
    rmSync(join(copy.dir, 'dist', 'grammars', 'tree-sitter-typescript.wasm'));
    await withU(async (u) => {
      write(u, E_PATH, E);
      const run = await lawcheckAt(copy.cli, u, ['check', '--base', 'main']);
      const said = run.stdout.split('\n').find((line) => line.startsWith('error[parser-failed]  '));
      assert.ok(said?.startsWith('error[parser-failed]  the grammar of typescript cannot be loaded: grammar tree-sitter-typescript.wasm not found in '), run.stdout);
      assert.ok(!/buildGrammars|build it/.test(run.stdout), run.stdout);
      assert.equal(run.code, 2);
      const doctor = await lawcheckAt(copy.cli, u, ['doctor']);
      const row = doctor.stdout.split('\n').find((line) => line.startsWith('fail  readers  '));
      assert.ok(row?.startsWith('fail  readers  the grammar of typescript cannot be loaded: grammar tree-sitter-typescript.wasm not found in '), doctor.stdout);
      assert.ok(!/buildGrammars|build it/.test(doctor.stdout), doctor.stdout);
      assert.ok(doctor.stdout.includes('\n  next: reinstall Lawcheck; a grammar it ships cannot be loaded\n'), doctor.stdout);
    });
  });
});

const ABSENT_LAW = 'lawcheck: 0.1.0\n\nrules:\n  absent:\n    why: The rule says what Lawcheck could not read.\n\ntypes:\n  code:\n    paths: ["src/**"]\n    rules: [absent]\n';

const ABSENT_RULE = `export async function check({ files: [file] }) {
  const tree = await file.tree();
  const uses = await file.uses();
  return [{ message: \`tree \${tree.absent ?? tree.root.type}, uses \${uses.absent ?? uses.uses.length}\` }];
}
`;

test('test 775: a language with no reader and a reader that fails give the rule a stated absence, never a crash of the run, and a large file has its tree', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, {
      '.lawcheck/law.yaml': ABSENT_LAW,
      '.lawcheck/rules/absent.mjs': ABSENT_RULE,
      'src/big.ts': `// ${'x'.repeat(512 * 1024)}\n`,
      'src/notes.md': '# Notes\n',
      'src/a.ts': "import { b } from './b';\n",
      'src/b.ts': 'export const b = 1;\n',
    });
    const said = (run: { stdout: string; stderr: string; code: number | null }) => {
      assert.equal(run.stderr, '');
      assert.equal(run.code, 1, run.stdout);
      return JSON.parse(run.stdout).findings.map((f: any) => `${f.file}  ${f.message}`);
    };
    assert.deepEqual(said(await lawcheck(repo, ['check', '--json'])), [
      'src/a.ts  tree program, uses 1',
      'src/b.ts  tree program, uses 0',
      'src/big.ts  tree program, uses 0',
      'src/notes.md  tree no-reader, uses no-reader',
    ]);
    await withCopy(async (copy) => {
      writeFileSync(join(copy.dir, 'dist', 'grammars', 'tree-sitter-typescript.wasm'), 'x');
      assert.deepEqual(said(await lawcheckAt(copy.cli, repo, ['check', '--json'])), [
        'src/a.ts  tree reader-failed, uses reader-failed',
        'src/b.ts  tree reader-failed, uses reader-failed',
        'src/big.ts  tree reader-failed, uses reader-failed',
        'src/notes.md  tree no-reader, uses no-reader',
      ]);
      const tried = await lawcheckAt(copy.cli, repo, ['try', 'absent', 'src/a.ts']);
      assert.deepEqual([tried.code, tried.stderr, tried.stdout.split('\n')[2]], [1, '', 'src/a.ts  error[absent]  tree reader-failed, uses reader-failed']);
    });
  });
});
