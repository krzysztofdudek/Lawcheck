import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progressBuffer } from '../../dist/adapters/machine/step-record.js';
import { lastStep } from '../../dist/protocol/progress-layout.js';
import { RUNES } from '../../dist/adapters/readers/runes.js';
import { Unreadable } from '../../dist/adapters/readers/unreadable.js';
import { record } from '../../dist/thread.js';
import { type Hint, type Kind, enc, fake, reads, ruleReads } from './readers-shared.ts';
import { turn } from '../harness/time.ts';

test('test 773: the reads of a script rule load no grammar and parse nothing until the rule asks, and a tree parses only its own file', async () => {
  const { runes, record } = fake({});
  const { serve, file } = reads({ 'a.ts': '', 'b.ts': '', 'c.java': '' }, runes);
  assert.deepEqual(record, { loaded: [], parsed: [], declared: [], classified: [], project: 0 });
  await serve('tree', file('b.ts'));
  assert.deepEqual(record.parsed, ['b.ts']);
  assert.deepEqual(record.declared, []);
});

test('test 773: the tree of a file is its nodes in preorder, with the type, the field, named, the range in the text, and the line and column of the start', async () => {
  const { serve, file } = reads({ 'a.ts': 'let é = f(\r\n  x);\n' }, RUNES);
  const answer = (await serve('tree', file('a.ts'))) as any;
  assert.equal(answer.language, 'typescript');
  assert.equal(answer.absent, null);
  const { types, fields, nodes } = answer.tree;
  const rows: string[] = [];
  for (let at = 0; at < nodes.length; at += 8) {
    rows.push(`${nodes[at]} ${types[nodes[at + 1]]} ${nodes[at + 2] < 0 ? '-' : fields[nodes[at + 2]]} ${nodes[at + 3] === 1 ? 'named' : 'anonymous'} ${nodes[at + 4]}-${nodes[at + 5]} ${nodes[at + 6]}:${nodes[at + 7]}`);
  }
  assert.deepEqual(rows, [
    '-1 program - named 0-18 1:0',
    '0 lexical_declaration - named 0-17 1:0',
    '1 let kind anonymous 0-3 1:0',
    '1 variable_declarator - named 4-16 1:4',
    '3 identifier name named 4-5 1:4',
    '3 = - anonymous 6-7 1:6',
    '3 call_expression value named 8-16 1:8',
    '6 identifier function named 8-9 1:8',
    '6 arguments arguments named 9-16 1:9',
    '8 ( - anonymous 9-10 1:9',
    '8 identifier - named 14-15 2:2',
    '8 ) - anonymous 15-16 2:3',
    '1 ; - anonymous 16-17 2:4',
  ]);
});

test('test 775: a file past the limit, a file with no reader and a reader that fails are absences that name their reason', async () => {
  const { runes, record } = fake({ failParse: 'b.ts' });
  const { serve, file } = reads({ 'a.ts': `${'x'.repeat(512 * 1024)}y`, 'b.ts': '', 'c.md': '', 'd.vue': '<template></template>' }, runes);
  assert.deepEqual(await serve('tree', file('a.ts')), { language: 'typescript', tree: null, absent: 'too-large' });
  assert.deepEqual(await serve('tree', file('b.ts')), { language: 'typescript', tree: null, absent: 'reader-failed' });
  assert.deepEqual(await serve('tree', file('c.md')), { language: null, tree: null, absent: 'no-reader' });
  assert.deepEqual(await serve('tree', file('d.vue')), { language: null, tree: null, absent: 'no-reader' });
  assert.deepEqual(await serve('uses', file('a.ts')), { uses: null, absent: 'too-large' });
  assert.deepEqual(await serve('uses', file('b.ts')), { uses: null, absent: 'reader-failed' });
  assert.deepEqual(await serve('uses', file('c.md')), { uses: null, absent: 'no-reader' });
  assert.deepEqual(await serve('uses', file('d.vue')), { uses: [], absent: null });
  assert.deepEqual(record.parsed, []);
});

test("test 774: a rule's uses are read once for every file it judges, each target with its type, and a reader that fails on one file leaves the others their uses", async () => {
  const use = (line: number, specifier: string) => ({ line, candidates: [{ kind: 'path', specifier } as Hint] });
  const uses = { 'domain/a.py': [use(1, 'app'), use(2, 'none')], 'domain/b.py': [use(3, 'app')], 'domain/c.py': [] };
  const classifyUse = (candidates: Hint[]): Kind => ((candidates[0] as { specifier: string }).specifier === 'app' ? { kind: 'resolved', owner: 'app', resolvedFile: 'app/x.py' } : { kind: 'absent', reason: 'unfollowed' });
  const files = { 'app/x.py': '', 'domain/a.py': '', 'domain/b.py': '', 'domain/c.py': '' };
  const once = fake({ uses, classifyUse });
  const { serve, file } = reads(files, once.runes);
  assert.deepEqual(await serve('uses', file('domain/a.py')), {
    uses: [
      { line: 1, kind: 'file', file: 'app/x.py', type: 'app' },
      { line: 2, kind: 'none', what: 'none', reason: 'unfollowed', candidates: [] },
    ],
    absent: null,
  });
  assert.deepEqual(await serve('uses', file('domain/b.py')), { uses: [{ line: 3, kind: 'file', file: 'app/x.py', type: 'app' }], absent: null });
  assert.deepEqual(once.record.parsed, ['app/x.py', 'domain/a.py', 'domain/b.py', 'domain/c.py']);
  const failing = fake({ uses, classifyUse, failUses: 'domain/b.py' });
  const second = reads(files, failing.runes);
  assert.deepEqual(await second.serve('uses', second.file('domain/b.py')), { uses: null, absent: 'reader-failed' });
  assert.deepEqual(await second.serve('uses', second.file('domain/c.py')), { uses: [], absent: null });
});

function times(paths: string[]): number {
  const count = new Map<string, number>();
  for (const path of paths) count.set(path, (count.get(path) ?? 0) + 1);
  return Math.max(...count.values());
}

test('R-120: a reader that fails on a file the rule judges fails that file, and the others of its group get their uses from one more read, not from a read of the whole group each', async () => {
  const files = { 'j/A.java': '', 'j/B.java': '', 'j/C.java': '', 'j/D.java': '', 'j/E.java': '' };
  const paths = Object.keys(files);
  const failing = fake({ failUses: 'j/B.java' });
  const serve = ruleReads({ root: '/nowhere', files: paths, bytes: (path) => enc.encode(files[path as keyof typeof files]), ownerOf: () => 'owner', typeOf: () => null }, failing.runes)(paths.map((path) => ({ path, text: '' })));
  const answers = [];
  for (const path of paths) answers.push(`${path} ${JSON.stringify(await serve('uses', { path, text: '' }))}`);
  assert.deepEqual(answers, [
    'j/A.java {"uses":[],"absent":null}',
    'j/B.java {"uses":null,"absent":"reader-failed"}',
    'j/C.java {"uses":[],"absent":null}',
    'j/D.java {"uses":[],"absent":null}',
    'j/E.java {"uses":[],"absent":null}',
  ]);
  assert.ok(times(failing.record.parsed) <= 2, failing.record.parsed.join(' '));
});

test('R-120: a reader that fails on a file read only for what it declares fails every file of its group, the files of another language keep their uses, and no file is read more than twice', async () => {
  const files = { 'a.ts': '', 'j/A.java': '', 'j/B.java': '', 'j/C.java': '', 'j/D.java': '' };
  const paths = Object.keys(files);
  const bound = ['a.ts', 'j/A.java', 'j/B.java', 'j/C.java'];
  const failing = fake({ failDeclarations: 'j/D.java' });
  const serve = ruleReads({ root: '/nowhere', files: paths, bytes: (path) => enc.encode(files[path as keyof typeof files]), ownerOf: () => 'owner', typeOf: () => null }, failing.runes)(bound.map((path) => ({ path, text: '' })));
  const answers = [];
  for (const path of bound) answers.push(`${path} ${JSON.stringify(await serve('uses', { path, text: '' }))}`);
  assert.deepEqual(answers, [
    'a.ts {"uses":[],"absent":null}',
    'j/A.java {"uses":null,"absent":"reader-failed"}',
    'j/B.java {"uses":null,"absent":"reader-failed"}',
    'j/C.java {"uses":null,"absent":"reader-failed"}',
  ]);
  assert.ok(times(failing.record.parsed) <= 2, failing.record.parsed.join(' '));
});

test('R-122: the uses of a file are read once in a run, however many rules ask for them, at once or one after another, and every rule gets the same answer', async () => {
  const use = (line: number, specifier: string) => ({ line, candidates: [{ kind: 'path', specifier } as Hint] });
  const classifyUse = (): Kind => ({ kind: 'resolved', owner: 'app', resolvedFile: 'app/x.py' });
  const { runes } = fake({ uses: { 'domain/a.py': [use(1, 'app')], 'j/A.java': [use(2, 'app')] }, classifyUse });
  const extracted: string[] = [];
  const counting = {
    ...runes,
    extractorForLanguage: (language: string) => {
      const extractor = runes.extractorForLanguage(language);
      return { ...extractor, uses: (file: { path: string }) => (extracted.push(file.path), extractor.uses(file)) };
    },
  };
  const files = { 'app/x.py': '', 'domain/a.py': '', 'domain/b.py': '', 'domain/c.py': '', 'j/A.java': '', 'j/B.java': '' };
  const paths = Object.keys(files).sort();
  const reads = ruleReads({ root: '/nowhere', files: paths, bytes: (path) => enc.encode(files[path as keyof typeof files]), ownerOf: () => 'owner', typeOf: (path) => (path.startsWith('app/') ? 'app' : null) }, counting);
  const bound = (list: string[]) => list.map((path) => ({ path, text: '' }));
  const file = (path: string) => ({ path, text: '' });
  const first = bound(['domain/a.py', 'domain/b.py', 'j/A.java']);
  const one = reads(first);
  const two = reads(first);
  const [fromOne, fromTwo] = await Promise.all([one('uses', file('domain/a.py')), two('uses', file('j/A.java'))]);
  const three = reads(bound(['domain/a.py', 'domain/b.py', 'domain/c.py', 'j/A.java', 'j/B.java']));
  const answers = [fromOne, fromTwo, await three('uses', file('domain/a.py')), await three('uses', file('j/A.java')), await three('uses', file('j/B.java')), await two('uses', file('domain/a.py'))];
  const reached = { kind: 'file', file: 'app/x.py', type: 'app' };
  assert.deepEqual(answers, [
    { uses: [{ line: 1, ...reached }], absent: null },
    { uses: [{ line: 2, ...reached }], absent: null },
    { uses: [{ line: 1, ...reached }], absent: null },
    { uses: [{ line: 2, ...reached }], absent: null },
    { uses: [], absent: null },
    { uses: [{ line: 1, ...reached }], absent: null },
  ]);
  assert.deepEqual(extracted.sort(), ['domain/a.py', 'domain/b.py', 'domain/c.py', 'j/A.java', 'j/B.java']);
});

test('R-125: the reads of a run take turns, so each parse runs under the step that names its own file and the rule that asked for it', async () => {
  const buffer = progressBuffer();
  record.attach(buffer);
  const seen: string[] = [];
  const { runes } = fake({});
  const waiting = {
    ...runes,
    createHost: () => {
      const host = runes.createHost();
      return {
        ...host,
        withParsedFile: async (path: string, content: string, fn: (tree: unknown) => unknown) => {
          await turn();
          seen.push(`${path} under ${lastStep(buffer).what}`);
          return host.withParsedFile(path, content, fn);
        },
      };
    },
  };
  const files = ['a.py', 'b.py'];
  const reads = ruleReads({ root: '/nowhere', files, bytes: () => enc.encode(''), ownerOf: () => 'owner', typeOf: () => null }, waiting);
  const file = (path: string) => ({ path, text: '' });
  await Promise.all([reads([file('a.py')], 'the script rule one')('tree', file('a.py')), reads([file('b.py')], 'the script rule two')('uses', file('b.py'))]);
  assert.deepEqual(seen.sort(), ['a.py under reading the tree of a.py for the script rule one', 'b.py under reading the uses of b.py for the script rule two']);
});

test('R-126: a use that reaches a file that cannot be read fails only the file that holds it, so every rule gets for any other file the uses that file gets alone, whichever rule asks first', async () => {
  const use = (line: number, specifier: string) => ({ line, candidates: [{ kind: 'path', specifier } as Hint] });
  const classifyUse = (_candidates: Hint[], from: string): Kind => {
    if (from === 'domain/y.py') throw new Unreadable('domain/z.py', 'EACCES');
    return { kind: 'resolved', owner: 'app', resolvedFile: 'app/w.py' };
  };
  const { runes } = fake({ uses: { 'domain/x.py': [use(1, 'app')], 'domain/y.py': [use(1, 'z')] }, classifyUse });
  const files = ['app/w.py', 'domain/x.py', 'domain/y.py', 'domain/z.py'];
  const file = (path: string) => ({ path, text: '' });
  const reached = { uses: [{ line: 1, kind: 'file', file: 'app/w.py', type: 'app' }], absent: null };
  const failed = { uses: null, absent: 'reader-failed' };
  for (const first of ['both', 'alone']) {
    const reads = ruleReads({ root: '/nowhere', files, bytes: () => enc.encode(''), ownerOf: () => 'owner', typeOf: (path) => (path.startsWith('app/') ? 'app' : null) }, runes);
    const both = reads([file('domain/x.py'), file('domain/y.py')]);
    const alone = reads([file('domain/x.py')]);
    const asked = first === 'both' ? [both('uses', file('domain/x.py')), alone('uses', file('domain/x.py'))] : [alone('uses', file('domain/x.py')), both('uses', file('domain/x.py'))];
    const [fromFirst, fromSecond] = await Promise.all(asked);
    assert.deepEqual([first, fromFirst, fromSecond, await both('uses', file('domain/y.py'))], [first, reached, reached, failed]);
  }
});

test('R-127: a use that reaches a file that cannot be read leaves the resolver nothing half built, so a later file of the same read that reaches it too fails as it does alone, whichever rule asks first', async () => {
  const files: Record<string, string> = {
    'pkgs/b/index.ts': 'export const s = 1;\n',
    'pkgs/b/package.json': '{ "name": "shared", "main": "index.ts" }',
    'pkgs/z/index.ts': 'export const o = 1;\n',
    'pkgs/z/package.json': '{ "name": "other", "main": "index.ts" }',
    'src/x.ts': "import { s } from 'shared';\n",
    'src/y.ts': "import { s } from 'shared';\n",
  };
  const paths = Object.keys(files).sort();
  const file = (path: string) => ({ path, text: files[path]! });
  const readsOf = (unreadable: string | null) =>
    ruleReads({
      root: '/nowhere',
      files: paths,
      bytes: (path) => {
        if (path === unreadable) throw new Unreadable(path, 'EACCES');
        return enc.encode(files[path]!);
      },
      ownerOf: (path) => (files[path] === undefined ? undefined : 'owner'),
      typeOf: (path) => (path.startsWith('pkgs/b/') ? 'shared' : null),
    });
  const readable = readsOf(null)([file('src/x.ts'), file('src/y.ts')]);
  assert.deepEqual(await readable('uses', file('src/y.ts')), { uses: [{ line: 1, kind: 'file', file: 'pkgs/b/index.ts', type: 'shared' }], absent: null });
  const failed = { uses: null, absent: 'reader-failed' };
  for (const first of ['both', 'alone']) {
    const reads = readsOf('pkgs/z/package.json');
    const both = reads([file('src/x.ts'), file('src/y.ts')]);
    const alone = reads([file('src/y.ts')]);
    const asked = first === 'both' ? [both('uses', file('src/y.ts')), alone('uses', file('src/y.ts'))] : [alone('uses', file('src/y.ts')), both('uses', file('src/y.ts'))];
    const [fromFirst, fromSecond] = await Promise.all(asked);
    assert.deepEqual([first, fromFirst, fromSecond, await both('uses', file('src/x.ts'))], [first, failed, failed, failed]);
  }
});

test('R-128: a C# use that reaches a project file that cannot be read leaves the reach of the projects nothing half built, so a later file of the same read that reaches it too fails as it does alone, whichever rule asks first', async () => {
  const files: Record<string, string> = {
    'app/App.csproj': '<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="Lib" /></ItemGroup></Project>\n',
    'app/X.cs': 'using LibNs;\nnamespace AppNs { class X { Thing t; } }\n',
    'app/Y.cs': 'using LibNs;\nnamespace AppNs { class Y { Thing t; } }\n',
    'b/B.fsproj': '<Project Sdk="Microsoft.NET.Sdk"></Project>\n',
    'lib/Lib.csproj': '<Project Sdk="Microsoft.NET.Sdk"></Project>\n',
    'lib/Thing.cs': 'namespace LibNs { public class Thing {} }\n',
  };
  const paths = Object.keys(files).sort();
  const file = (path: string) => ({ path, text: files[path]! });
  const readsOf = (unreadable: string | null) =>
    ruleReads({
      root: '/nowhere',
      files: paths,
      bytes: (path) => {
        if (path === unreadable) throw new Unreadable(path, 'EACCES');
        return enc.encode(files[path]!);
      },
      ownerOf: (path) => (files[path] === undefined ? undefined : 'owner'),
      typeOf: (path) => (path.startsWith('lib/') ? 'lib' : null),
    });
  const readable = readsOf(null)([file('app/X.cs'), file('app/Y.cs')]);
  assert.deepEqual(await readable('uses', file('app/Y.cs')), { uses: [{ line: 2, kind: 'file', file: 'lib/Thing.cs', type: 'lib' }], absent: null });
  const failed = { uses: null, absent: 'reader-failed' };
  for (const first of ['both', 'alone']) {
    const reads = readsOf('b/B.fsproj');
    const both = reads([file('app/X.cs'), file('app/Y.cs')]);
    const alone = reads([file('app/Y.cs')]);
    const asked = first === 'both' ? [both('uses', file('app/Y.cs')), alone('uses', file('app/Y.cs'))] : [alone('uses', file('app/Y.cs')), both('uses', file('app/Y.cs'))];
    const [fromFirst, fromSecond] = await Promise.all(asked);
    assert.deepEqual([first, fromFirst, fromSecond, await both('uses', file('app/X.cs'))], [first, failed, failed, failed]);
  }
});
