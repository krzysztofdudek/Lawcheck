import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check, lawcheck, write } from './helpers.ts';
import { bothWays, errorsOf, FOO, headOf, lawOf, lines, notesOf, onBranch, put, rulePath, typeOf, word } from './old-findings-shared.ts';
import type { Files } from './old-findings-shared.ts';

const RULE = rulePath('no-foo');
const findsFoo = "file.lines.flatMap((text, at) => (text.includes('foo') ? [{ line: at + 1, message: 'holds foo' }] : []))";

test('test 2053: a rule that remembers its answers by path gives the text of the base an answer of its own, so a new finding blocks', async () => {
  // The finding has no line, so nothing but the comparison could refuse an answer that belongs to the other text.
  const rule = "const known = new Map();\nexport function check({ files: [file] }) {\n  if (!known.has(file.path)) known.set(file.path, file.text.includes('foo') ? [{ message: 'holds foo' }] : []);\n  return known.get(file.path);\n}\n";
  await onBranch({ ...FOO, [RULE]: rule, 'src/a.ts': 'x\n', 'src/b.ts': 'foo\n' }, async (repo) => {
    put(repo, { 'src/a.ts': 'x\nfoo\n', 'src/b.ts': 'foo\nend\n' });
    const { change } = await bothWays(repo);
    assert.deepEqual(change.findings.map(({ file, debt }) => [file, debt]), [['src/a.ts', false], ['src/b.ts', true]]);
  });
});

test('test 2054: what a rule prints comes once, from the text of today', async () => {
  const rule = `console.log('loaded');\nexport function check({ files: [file] }) {\n  console.log('sees ' + file.lines.length);\n  return ${findsFoo};\n}\n`;
  await onBranch({ ...FOO, [RULE]: rule, 'src/a.ts': 'foo\n' }, async (repo) => {
    write(repo, 'src/a.ts', 'foo\nend\n');
    const run = await lawcheck(repo, ['check', '--base', 'main'], {}, { expect: { stderr: /^loaded\nsees 2\n$/ } });
    assert.deepEqual([headOf(run), run.stderr], ['lawcheck: PASS  1 changed file (against main), 1 finding in debt', 'loaded\nsees 2\n']);
  });
});

// Each rule finds the names of the text that the catalogue of the work tree lacks. The change takes a name out of the catalogue, so the text of the base would hold the finding too when it is judged with the catalogue of today.
const CATALOGUE = { 'src/names.json': '["one", "two"]\n', 'src/names.mjs': 'export default ["one", "two"];\n' };
const catalogued = (load: string, top = ''): string =>
  `${top}export async function check({ files: [file] }) {\n  if (!file.path.endsWith('a.ts')) return [];\n  const known = ${load};\n  return file.lines.filter((name) => name !== '' && !known.includes(name)).map((name) => ({ message: 'uses ' + name }));\n}\n`;
const text = "readFileSync('src/names.json', 'utf8')";
const HELPER = '.lawcheck/rules/lib/names.mjs';
const PACKAGE = 'node_modules/reads-files/';

// What the rule does, its text, and how the note says that it reads.
const readers: [string, string, string, Files?][] = [
  ['imports node:fs', '.lawcheck/rules/no-foo.mjs uses node:fs', catalogued(`JSON.parse(${text})`, "import { readFileSync } from 'node:fs';\n")],
  ['imports fs/promises in the call', '.lawcheck/rules/no-foo.mjs uses node:fs/promises', catalogued("JSON.parse(await (await import('f' + 's/promises')).readFile('src/names.json', 'utf8'))")],
  ['takes fs from process.getBuiltinModule', '.lawcheck/rules/no-foo.mjs uses node:fs', catalogued(`JSON.parse(process.getBuiltinModule('fs').${text})`)],
  ['takes getBuiltinModule from node:process', '.lawcheck/rules/no-foo.mjs uses node:fs', catalogued(`JSON.parse(getBuiltinModule('fs').${text})`, "import { getBuiltinModule } from 'node:process';\n")],
  ['takes fs from createRequire', '.lawcheck/rules/no-foo.mjs uses node:module', catalogued(`JSON.parse(require('fs').${text})`, "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\n")],
  ['requires the file itself', '.lawcheck/rules/no-foo.mjs uses node:module', catalogued("require('../../src/names.json')", "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\n")],
  ['imports a module of the work tree', '.lawcheck/rules/no-foo.mjs uses src/names.mjs', catalogued('names', "import names from '../../src/names.mjs';\n")],
  ['imports a JSON file of the work tree', '.lawcheck/rules/no-foo.mjs uses src/names.json', catalogued('names', "import names from '../../src/names.json' with { type: 'json' };\n")],
  ['uses a helper that reads', '.lawcheck/rules/lib/names.mjs uses node:fs', catalogued('names()', "import { names } from './lib/names.mjs';\n"), { [HELPER]: `import { readFileSync } from 'node:fs';\nexport const names = () => JSON.parse(${text});\n` }],
  ['uses a package that reads', 'the package reads-files uses node:fs', catalogued('names()', "import names from 'reads-files';\n"), { [`${PACKAGE}package.json`]: '{ "name": "reads-files", "main": "index.js" }\n', [`${PACKAGE}index.js`]: `module.exports = () => JSON.parse(require('fs').${text});\n` }],
  ['uses a package that calls the loaders of Node itself', 'the package reads-files uses src/names.json', catalogued('names()', "import names from 'reads-files';\n"), { [`${PACKAGE}package.json`]: '{ "name": "reads-files", "main": "index.js" }\n', [`${PACKAGE}index.js`]: "module.exports = () => {\n  const read = { exports: null };\n  require.extensions['.json'](read, process.cwd() + '/src/names.json');\n  return read.exports;\n};\n" }],
  ['asks for the file by an import that may fail', '.lawcheck/rules/no-foo.mjs uses src/gone.mjs', "export async function check({ files: [file] }) {\n  if (!file.path.endsWith('a.ts')) return [];\n  const there = await import('../../src/gone.mjs').then(() => true, () => false);\n  return there ? [] : [{ message: 'uses two' }];\n}\n", { 'src/gone.mjs': 'export {};\n' }],
];

for (const [what, how, rule, more = {}] of readers) {
  test(`test 2055: a rule that ${what} is not compared, so what a change of the catalogue brings blocks, and a note names the rule`, async () => {
    await onBranch({ ...FOO, ...CATALOGUE, ...more, [RULE]: rule, 'src/a.ts': 'one\ntwo\n' }, async (repo) => {
      put(repo, { 'src/names.json': '["one"]\n', 'src/names.mjs': 'export default ["one"];\n', 'src/a.ts': 'two\none\n' });
      rmSync(join(repo, 'src/gone.mjs'), { force: true });
      const run = await check(repo);
      assert.deepEqual(errorsOf(run), ['src/a.ts  error[no-foo]  uses two'], run.stdout);
      assert.deepEqual(notesOf(run), [`note: no-foo reads files itself (${how}), so its findings in the changed files are not compared with the base and count as new`]);
      assert.equal((await bothWays(repo)).code, 1);
    });
  });
}

test('test 2105: standard input of a rule is an empty stream whose class opens no file, and a rule that imports node:process is compared', async () => {
  const rule = "import { stdin } from 'node:process';\nexport async function check({ files: [file] }) {\n  const read = await stdin.toArray();\n  const opens = await Promise.resolve().then(() => new stdin.constructor('src/names.json').toArray()).then(() => true, () => false);\n  return [{ message: `reads ${read.length}, opens ${opens}` }];\n}\n";
  await onBranch({ ...FOO, ...CATALOGUE, [RULE]: rule, 'src/a.ts': 'one\n' }, async (repo) => {
    write(repo, 'src/a.ts', 'one\ntwo\n');
    const run = await check(repo, '--full', '--base', 'main');
    assert.deepEqual([errorsOf(run), notesOf(run)], [[], []], run.stdout);
    assert.ok(run.stdout.includes('src/a.ts  warning[no-foo]  reads 0, opens false'), run.stdout);
  });
});

test('test 2080: in a new file, where nothing can be old, no note names a rule that reads files', async () => {
  await onBranch({ ...FOO, [RULE]: `import 'node:fs';\n${word('foo')}`, 'src/a.ts': 'x\n' }, async (repo) => {
    write(repo, 'src/b.ts', 'foo\n');
    const run = await check(repo);
    assert.deepEqual([errorsOf(run), notesOf(run)], [['src/b.ts:1  error[no-foo]  holds foo'], []]);
  });
});

test('test 2056: a rule whose helpers, lists and packages read nothing is compared', async () => {
  const rule = `import { basename } from 'node:path';\nimport { createHash } from 'node:crypto';\nimport words from './lib/words.json' with { type: 'json' };\nimport has from 'plain-package';\nexport function check({ files: [file] }) {\n  createHash('sha256').update(basename(file.path));\n  return words.filter((name) => has(file.text, name)).map((name) => ({ message: 'holds ' + name }));\n}\n`;
  const files = { '.lawcheck/rules/lib/words.json': '["foo", "bar"]\n', 'node_modules/plain-package/package.json': '{ "name": "plain-package", "main": "index.js" }\n', 'node_modules/plain-package/index.js': 'module.exports = (text, name) => text.includes(name);\n' };
  await onBranch({ ...FOO, ...files, [RULE]: rule, 'src/a.ts': 'foo\n' }, async (repo) => {
    write(repo, 'src/a.ts', 'foo\nbar\n');
    const run = await check(repo);
    assert.deepEqual([errorsOf(run), notesOf(run)], [['src/a.ts  error[no-foo]  holds bar'], []]);
    assert.match(headOf(run), /1 finding in debt$/);
  });
});

const TWO: Files = {
  '.lawcheck/law.yaml': lawOf({ 'no-foo': '', shaky: '' }, typeOf('code', 'src/**', ['no-foo', 'shaky'])),
  [RULE]: word('foo'),
  [rulePath('shaky')]: `export function check({ files: [file] }) {\n  if (file.text.includes('boom')) throw new Error('boom');\n  return ${findsFoo};\n}\n`,
};

test('test 2051: a rule that crashes on the old text of one file ends no run: its findings there block, a note says why, and in the other files it is compared', async () => {
  await onBranch({ ...TWO, 'src/a.ts': 'foo\nboom\n', 'src/b.ts': 'foo\n', 'src/c.ts': 'foo\n' }, async (repo) => {
    put(repo, { 'src/a.ts': 'foo\n', 'src/b.ts': 'foo\nend\n', 'src/c.ts': 'foo\nend\n' });
    const run = await check(repo);
    assert.equal(headOf(run), 'lawcheck: FAIL  1 error in 3 changed files (against main), 5 findings in debt');
    assert.deepEqual(errorsOf(run), ['src/a.ts:1  error[shaky]  holds foo']);
    assert.deepEqual(notesOf(run), ['note: shaky crashed on the old text of src/a.ts, so its findings there count as new']);
    await bothWays(repo);
  });
});

test('test 2052: a rule that crashes on the text of today ends the run with exit 2', async () => {
  await onBranch({ ...TWO, 'src/a.ts': 'foo\n' }, async (repo) => {
    write(repo, 'src/a.ts', 'foo\nboom\n');
    const run = await check(repo);
    assert.deepEqual([errorsOf(run), run.code], [[`${rulePath('shaky')}  error[rule-crashed]  throws on src/a.ts: boom`], 2]);
  });
});

test('test 2057: on the old text filesOf(), is(), the type and uses() give the state of the base', async () => {
  const rule = `export async function check({ files: [file], repo }) {
  if (!file.path.endsWith('a.ts')) return [];
  const { uses } = await file.uses();
  const used = uses.map((use) => use.file + ' of ' + use.type).join();
  return [{ message: [file.type, file.is('code'), repo.filesOf('code').join(), repo.filesOf('late').join(), used].join(' | ') }];
}
`;
  const law = lawOf({ 'no-foo': '' }, typeOf('code', 'src/**', ['no-foo'], '    types:\n      late:\n        paths: ["src/late/**"]\n'));
  await onBranch({ '.lawcheck/law.yaml': law, [RULE]: rule, 'src/a.ts': "import './b.js';\n", 'src/b.ts': 'x\n' }, async (repo) => {
    // Nothing the rule sees of the repository changes, so its answer is the one of the base.
    write(repo, 'src/a.ts', "import './b.js';\nend();\n");
    assert.equal((await check(repo)).code, 0);
    // A new file changes the answer of today alone. Were the text of the base judged beside the files of today, both would be equal.
    write(repo, 'src/late/c.ts', 'x\n');
    assert.deepEqual(errorsOf(await check(repo)), ['src/a.ts  error[no-foo]  code | true | src/a.ts,src/b.ts,src/late/c.ts | src/late/c.ts | src/b.ts of code']);
  });
});

test('test 2066: a finding that the old text gave only because it did not parse is not taken for the base\'s', async () => {
  const rule = "export async function check({ files: [file] }) {\n  const { root } = await file.tree();\n  return root.children.some(({ type }) => type === 'export_statement') ? [] : [{ message: 'exports nothing' }];\n}\n";
  await onBranch({ ...FOO, [RULE]: rule, 'src/a.ts': 'const x = {{{ ;\nexport const y = 1;\n', 'src/b.ts': 'const x = 1;\n' }, async (repo) => {
    put(repo, { 'src/a.ts': 'const x = 1;\n', 'src/b.ts': 'const x = 2;\n' });
    const run = await check(repo);
    assert.deepEqual(errorsOf(run), ['src/a.ts  error[no-foo]  exports nothing']);
    assert.deepEqual(notesOf(run), ['note: no-foo read the old text of src/a.ts, which does not parse where the new text does, so its findings there count as new']);
    assert.match(headOf(run), /1 finding in debt$/);
  });
});

test('test 2100: a finding from the uses of an old text that did not parse is not taken for the base\'s either', async () => {
  const rule = "export async function check({ files: [file] }) {\n  if (!file.path.endsWith('a.ts')) return [];\n  const { uses } = await file.uses();\n  return uses.length > 0 ? [] : [{ message: 'uses nothing' }];\n}\n";
  await onBranch({ ...FOO, [RULE]: rule, 'src/a.ts': "const x = {{{ ;\nimport './b.js';\n", 'src/b.ts': 'x\n' }, async (repo) => {
    write(repo, 'src/a.ts', 'const x = 1;\n');
    const run = await check(repo);
    assert.deepEqual(errorsOf(run), ['src/a.ts  error[no-foo]  uses nothing'], run.stdout);
    assert.deepEqual(notesOf(run), ['note: no-foo read the old text of src/a.ts, which does not parse where the new text does, so its findings there count as new']);
  });
});

const uses = (...mayUse: string[]) => lawOf({ 'no-foo': '' }, `${typeOf('api', 'src/api/**', ['no-foo'], `    may_use: [${['api', ...mayUse].join(', ')}]\n`)}${typeOf('db', 'src/db/**', [])}${typeOf('web', 'src/web/**', [])}`);

test('test 2049: under a may_use list that the change narrows, an old use is debt and a new one blocks', async () => {
  await onBranch({ ...FOO, '.lawcheck/law.yaml': uses('db', 'web'), 'src/api/a.ts': "import '../db/one.js';\n", 'src/db/one.ts': 'x\n', 'src/web/two.ts': 'x\n' }, async (repo) => {
    write(repo, '.lawcheck/law.yaml', uses());
    write(repo, 'src/api/a.ts', "import '../db/one.js';\nimport '../web/two.js';\n");
    const { change } = await bothWays(repo);
    assert.deepEqual(change.findings.map(({ line, debt }) => [line, debt]), [[2, false], [1, true]]);
  });
});

test('test 2067: a forbidden use stays old when the file it reaches moved, and so does one between two moved files', async () => {
  const body = lines('export const one = 1;', 'export const two = 2;', 'export const three = 3;', 'export const four = 4;');
  const user = `import '../db/one.js';\n${body}`;
  await onBranch({ ...FOO, '.lawcheck/law.yaml': uses(), 'src/api/a.ts': user, 'src/api/b.ts': `${user}b();\n`, 'src/db/one.ts': body }, async (repo) => {
    for (const path of ['src/db/one.ts', 'src/api/b.ts']) rmSync(join(repo, path));
    const moved = user.replace('one.js', 'sub/one.js');
    put(repo, { 'src/db/sub/one.ts': body, 'src/api/a.ts': moved, 'src/api/sub/b.ts': `${moved.replace('../', '../../')}b();\n` });
    const { change, code } = await bothWays(repo);
    assert.deepEqual([change.findings.map(({ file, debt }) => [file, debt]), code], [[['src/api/a.ts', true], ['src/api/sub/b.ts', true]], 0]);
  });
});

const LOOKS = 'node_modules/looks/';
const found = (there: string, top = ''): string =>
  `${top}export async function check({ files: [file] }) {\n  if (!file.path.endsWith('a.ts')) return [];\n  return ${there} ? [] : [{ message: 'uses two' }];\n}\n`;
const looks = (body: string): [string, Files] => [
  found('looks()', "import looks from 'looks';\n"),
  { [`${LOOKS}package.json`]: '{ "name": "looks", "main": "index.js" }\n', [`${LOOKS}index.js`]: `module.exports = () => ${body};\n` },
];

const there = (name: string): string => `module.exports = () => {\n  try {\n    return require.resolve('${name}') !== '';\n  } catch {\n    return false;\n  }\n};\n`;

// What the rule does, its text, its other files, and what the change takes away.
const unseen: [string, string, Files?, string?][] = [
  ["asks Node's loader whether a file is there", ...looks("module.constructor._stat(process.cwd() + '/src/gone/package.json') === 0")],
  ["searches for a file with Node's own search", ...looks("Boolean(module.constructor._findPath(process.cwd() + '/src/gone/index.mjs', ['']))")],
  ["asks Node's loader for a package.json", ...looks("Boolean(module.constructor._readPackage(process.cwd() + '/src/gone')?.exists)")],
  ['asks whether a file is there by require.resolve in a helper', found('there()', "import there from './lib/there.cjs';\n"), { '.lawcheck/rules/lib/there.cjs': there('../../../src/gone/index.mjs') }],
  ['asks for a file by the name of its own package in a helper', found('there()', "import there from './lib/there.cjs';\n"), { '.lawcheck/rules/lib/there.cjs': there('app/gone') }],
  ['asks for a name that package.json may offer', found("await import('app/gone').then(() => true, () => false)"), {}, 'package.json'],
  ['imports a file by the name of the package it stands in', found("await import('app/gone').then(() => true, () => false)")],
];

for (const [what, rule, more = {}, gone = 'src/gone'] of unseen) {
  test(`test 2091: a rule that ${what} is not compared, so what the change of that file brings blocks, and a note names the rule`, async () => {
    const files = { 'package.json': '{ "name": "app", "exports": { "./gone": "./src/gone/index.mjs" } }\n', 'src/gone/index.mjs': 'export {};\n', 'src/gone/package.json': '{ "name": "gone" }\n' };
    await onBranch({ ...FOO, ...files, ...more, [RULE]: rule, 'src/a.ts': 'one\n' }, async (repo) => {
      write(repo, 'src/a.ts', 'two\n');
      assert.equal((await check(repo)).stdout, 'lawcheck: PASS  1 changed file (against main)\n');
      if (gone === 'package.json') write(repo, gone, '{ "name": "app", "exports": {} }\n');
      else rmSync(join(repo, gone), { recursive: true });
      const run = await check(repo);
      assert.deepEqual(errorsOf(run), ['src/a.ts  error[no-foo]  uses two'], run.stdout);
      assert.equal(notesOf(run).length, 1);
    });
  });
}
