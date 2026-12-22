import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { ROOT } from '../harness/tool.ts';

const DISCOVERED = ['unit', 'acceptance', 'contract', 'properties', 'security', 'limits', 'environments', 'guard'];

function files(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...files(path));
    else out.push(relative(ROOT, path).split(sep).join('/'));
  }
  return out;
}

const map = JSON.parse(readFileSync(join(ROOT, 'tests', 'map.json'), 'utf8')) as Record<string, string[]>;

test('question 95: tests/map.json names the tests of every file of src/', () => {
  const unmapped = files(join(ROOT, 'src')).filter((path) => map[path] === undefined || map[path]!.length === 0);
  assert.deepEqual(unmapped, []);
});

test('question 95: tests/map.json names the tests of every file of plugin/hooks/, and a file that lacks a key is named (control)', () => {
  const unmapped = (paths: string[]) => paths.filter((path) => map[path] === undefined || map[path]!.length === 0);
  const hooks = files(join(ROOT, 'plugin', 'hooks'));
  assert.ok(hooks.includes('plugin/hooks/lib/session-start.mjs'), hooks.join(', '));
  assert.deepEqual(unmapped(hooks), []);
  assert.deepEqual(unmapped([...hooks, 'plugin/hooks/planted.mjs']), ['plugin/hooks/planted.mjs']);
});

test('question 95: tests/run.ts runs the tests tests/map.json names for a file outside src/', () => {
  const env: NodeJS.ProcessEnv = { ...process.env, LAWCHECK_RECORD: '', LAWCHECK_ONLY: 'test 152' };
  // Under node --test this process carries NODE_TEST_CONTEXT, which makes a nested node --test report to its parent instead of printing.
  delete env.NODE_TEST_CONTEXT;
  assert.deepEqual(map['plugin/hooks/lib/deadline.mjs'], ['tests/acceptance/plugin.test.ts']);
  const run = spawnSync(process.execPath, [join(ROOT, 'tests', 'run.ts'), 'commit', 'plugin/hooks/lib/deadline.mjs'], { cwd: ROOT, encoding: 'utf8', env });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /ran 1 test files, 1 tests: 1 passed, 0 failed/);
  assert.ok(!run.stdout.includes('no tests are mapped'), run.stdout);
});

// tsc never deletes what it built from a source that has since moved, so an import of the old path would pass here and fail on a fresh build.
function orphans(built: string[], sources: string[]): string[] {
  const held = new Set(sources.map((path) => path.replace(/^src\//, 'dist/').replace(/\.([cm]?)ts$/, '.$1js')));
  return built.filter((path) => /\.[cm]?js$/.test(path) && !held.has(path));
}

test('question 95: every JavaScript file of dist/ is built from a source in src/, and one whose source is gone is named (control)', () => {
  const built = files(join(ROOT, 'dist'));
  const sources = files(join(ROOT, 'src'));
  assert.ok(built.includes('dist/cli.js'), 'dist/ is not built');
  assert.deepEqual(orphans(built, sources), [], 'delete dist/ and run npm run build');
  assert.deepEqual(orphans([...built, 'dist/moved.js', 'dist/moved.cjs'], sources), ['dist/moved.js', 'dist/moved.cjs']);
});

test('question 95: tests/map.json names only files that exist, and test files that the runner finds', () => {
  const missing: string[] = [];
  for (const [source, tests] of Object.entries(map)) {
    if (!existsSync(join(ROOT, source))) missing.push(source);
    for (const path of tests) {
      const found = existsSync(join(ROOT, path)) && path.endsWith('.test.ts') && DISCOVERED.some((dir) => path.startsWith(`tests/${dir}/`));
      if (!found) missing.push(`${source} -> ${path}`);
    }
  }
  assert.deepEqual(missing, []);
});
