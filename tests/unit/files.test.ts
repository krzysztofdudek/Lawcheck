import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { convertedPaths } from '../../dist/adapters/git/converted.js';
import { Git, splitZ } from '../../dist/adapters/git/git.js';
import { comparePaths } from '../../dist/core/text/order.js';

test('S1-2: a path with an invalid UTF-8 byte is kept, the byte written as \\x and two digits', () => {
  const output = Buffer.concat([
    Buffer.from('src/a.ts\0', 'utf8'),
    Buffer.from([0x73, 0x72, 0x63, 0x2f, 0xff, 0x2e, 0x74, 0x73, 0x00]),
    Buffer.from('src/żółw.ts\0src/with space\t.ts\0', 'utf8'),
    Buffer.from([0x61, 0xc3, 0x00, 0x62, 0xed, 0xa0, 0x80, 0x00, 0x63, 0xe2, 0x82, 0xac, 0xf0, 0x9f, 0x00]),
  ]);
  assert.deepEqual(splitZ(output), ['src/a.ts', 'src/\\xff.ts', 'src/żółw.ts', 'src/with space\t.ts', 'a\\xc3', 'b\\xed\\xa0\\x80', 'c€\\xf0\\x9f']);
});

test('check-slice §4: empty output holds no path', () => {
  assert.deepEqual(splitZ(Buffer.alloc(0)), []);
});

test('check-slice §4: paths compare by UTF-16 code units', () => {
  assert.deepEqual(['b', 'B', 'a', 'ż', 'z'].sort(comparePaths), ['B', 'a', 'b', 'z', 'ż']);
});

test('S1-2: a path that holds a line break, a carriage return or a backslash is kept, each written as an escape', () => {
  assert.deepEqual(splitZ(Buffer.from('src/a\nb.ts\0src/c\rd.ts\0src/e.ts\0src/f\\g.ts\0src/h\\nb.ts\0', 'utf8')), ['src/a\\nb.ts', 'src/c\\rd.ts', 'src/e.ts', 'src/f\\\\g.ts', 'src/h\\\\nb.ts']);
});

// git before 2.40 refuses --source, and its git diff writes the index again when the time of a file no longer matches it.
class OldGit extends Git {
  override run(root: string, args: string[], extra = {}, input?: Buffer) {
    if (args.some((arg) => arg.startsWith('--source='))) return { status: 129, stdout: Buffer.alloc(0), stderr: Buffer.from("error: unknown option `source'\n") };
    return super.run(root, args, extra, input);
  }
}

test('test 2294: with a git that reads no attributes of a commit, asking which files git keeps in another form leaves the index as it was', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lawcheck-old-git-'));
  try {
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd: dir });
    git('init', '-q');
    writeFileSync(join(dir, 'a.ts'), 'a\n');
    git('add', '.');
    git('commit', '-qm', 'a');
    const past = new Date(Date.now() - 3600_000);
    utimesSync(join(dir, 'a.ts'), past, past);
    const lifetime = {
      guardedFolder: (prefix: string) => mkdtempSync(join(tmpdir(), prefix)),
      releaseFolder: (folder: string) => rmSync(folder, { recursive: true, force: true }),
    };
    const before = readFileSync(join(dir, '.git', 'index'));
    const old = new OldGit(process.env, { step: () => {} } as never, lifetime as never);
    assert.deepEqual([...convertedPaths(old, dir, 'HEAD', ['a.ts'])], []);
    assert.deepEqual(readFileSync(join(dir, '.git', 'index')), before);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
