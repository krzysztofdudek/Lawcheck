import { test } from 'node:test';
import { example } from '../harness/examples.ts';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { append, check, findingLines, git, inTemp, lawcheck, lawcheckAt, makeR, makeSample, makeU, startLawcheck, withCopy, write } from './helpers.ts';
import { makeL } from './languages-bench.ts';

const FINDINGS = example('dependency-l-findings').split('\n');

const UNRESOLVED = example('dependency-l-unresolved').split('\n');

function unresolvedLine(u: any): string {
  const answer = u.reason === null ? u.answer : `${u.answer} ${u.reason}`;
  return `${u.file}:${u.line}  ${answer}  ${u.what}${u.candidates.length === 0 ? '' : `  [${u.candidates.join(', ')}]`}`;
}

function place(finding: { file: string; line?: number }): string {
  return finding.line === undefined ? finding.file : `${finding.file}:${finding.line}`;
}

test('test 88: one use from domain to app in each language', async () => {
  await inTemp(async (dir) => {
    const l = makeL(dir);
    const run = await lawcheck(l, ['check', '--json']);
    const document = JSON.parse(run.stdout);
    assert.deepEqual(document.scope, { mode: 'change', base: null, files: 36, law_changed: false, law: null });
    assert.deepEqual(document.summary, { errors: 15, warnings: 0, debt: 0, not_read: 0, waivers: 0, unresolved: 7 });
    assert.deepEqual(
      document.findings.map((f: any) => `${place(f)}  ${f.severity}[${f.code}]  ${f.message}`),
      FINDINGS,
    );
    assert.ok(document.findings.every((f: any) => f.rule === null && f.debt === false), run.stdout);
    assert.deepEqual(
      document.unresolved.map(unresolvedLine),
      UNRESOLVED,
    );
    assert.ok(document.unresolved.every((u: any) => u.debt === false), run.stdout);
    assert.equal(run.code, 1);

    const text = await lawcheck(l, ['check']);
    assert.equal(text.stdout.split('\n')[0], 'lawcheck: FAIL  15 errors in 36 files (no base: every file counts as changed), 7 unresolved uses');
    assert.deepEqual(findingLines(text.stdout), FINDINGS);

    git(l, 'checkout', '-q', '-b', 'work');
    append(l, 'kotlin/src/main/kotlin/com/acme/k/domain/Order.kt', '// end\n');
    append(l, 'cs/domain/Order.cs', '// end\n');
    append(l, 'ruby/domain/order.rb', '# end\n');
    const changed = await check(l);
    assert.equal(changed.stdout, 'lawcheck: PASS  3 changed files (against main), 4 findings in debt, 1 unresolved use\n');
    const listed = JSON.parse((await check(l, '--base', 'main', '--json')).stdout).findings;
    assert.deepEqual(
      listed.map((f: any) => `${place(f)}  error[${f.code}]  ${f.message}`),
      FINDINGS.filter((line) => /^(cs\/domain\/Order\.cs:5|kotlin\/src\/main\/kotlin\/com\/acme\/k\/domain\/Order\.kt:3|ruby\/domain\/order\.rb:[16])  /.test(line)),
    );
    assert.deepEqual(listed.map((f: any) => [f.severity, f.debt]), Array(4).fill(['warning', true]));
    assert.equal(changed.code, 0);
  });
});

const NAMED = ['cs/domain/Order.cs', 'java/src/main/java/com/acme/domain/Order.java', 'kotlin/src/main/kotlin/com/acme/k/domain/Order.kt', 'ruby/domain/order.rb', 'rust/src/domain/mod.rs'];

const readersOf = (repo: string) => join(repo, '.lawcheck', '.local', 'readers');

function packs(repo: string): Record<string, string> {
  return Object.fromEntries(readdirSync(readersOf(repo)).sort().map((group) => [group, readFileSync(join(readersOf(repo), group), 'utf8')]));
}

// The run with the packs the runs before it left, then the same run with none; both must print the same and exit the same.
async function withAndWithout(repo: string, args: string[]): Promise<string> {
  const warm = await lawcheck(repo, args);
  rmSync(join(repo, '.lawcheck', '.local'), { recursive: true, force: true });
  const cold = await lawcheck(repo, args);
  assert.equal(warm.stdout, cold.stdout, args.join(' '));
  assert.equal(warm.code, cold.code, args.join(' '));
  return `${cold.code}\n${cold.stdout}`;
}

test('test 798: on the test repositories that hold no Java, Kotlin, C#, Ruby or Rust, check writes no cache and gives the same output on a second run', async () => {
  await inTemp(async (dir) => {
    for (const repo of [makeSample(join(dir, 'sample')), makeU(join(dir, 'u')), makeR(join(dir, 'r'))]) {
      for (const args of [['check', '--full', '--json'], ['check', '--base', 'main']]) await withAndWithout(repo, args);
      assert.equal(existsSync(join(repo, '.lawcheck', '.local')), false, repo);
    }
  });
});

test('test 798: on L, and after a changed, a renamed and a deleted file of it, check gives the same output with the reader cache and without it', async () => {
  await inTemp(async (dir) => {
    const l = makeL(dir);
    git(l, 'checkout', '-q', '-b', 'work');
    const states: string[] = [];
    const state = async () => {
      states.push(await withAndWithout(l, ['check', ...NAMED, '--json']));
    };
    await state();
    assert.deepEqual(Object.keys(packs(l)), ['csharp', 'jvm', 'ruby', 'rust']);
    write(l, 'cs/app/Service.cs', 'namespace Shop.App;\n\npublic class Servant { public Clock Now; }\n');
    await state();
    renameSync(join(l, 'ruby/app/service.rb'), join(l, 'ruby/app/services.rb'));
    await state();
    rmSync(join(l, 'kotlin/src/main/kotlin/com/acme/k/app/Service.kt'));
    await state();
    for (let i = 1; i < states.length; i++) assert.notEqual(states[i], states[i - 1], `state ${i}`);
    await withAndWithout(l, ['check', '--base', 'main']);
  });
});

// A custom section at the end of a WebAssembly module changes its bytes and not what it does: id 0, its size, then a name and a payload.
function withCustomSection(module: Uint8Array): Uint8Array {
  const name = Buffer.from('lawcheck');
  const payload = Buffer.from('another build');
  return Buffer.concat([module, Buffer.from([0, 1 + name.length + payload.length, name.length]), name, payload]);
}

test('test 799: a check by another version of Lawcheck, or with another Java grammar, takes no entry of the packs written before it and gives the same output', async () => {
  await inTemp(async (dir) => {
    await withCopy(async (copy) => {
      const l = makeL(dir);
      const args = ['check', ...NAMED, '--json'];
      const first = await lawcheck(l, args);
      const before = packs(l);
      const manifest = readFileSync(join(copy.dir, 'package.json'), 'utf8');
      writeFileSync(join(copy.dir, 'package.json'), manifest.replace(/"version": "[^"]*"/, '"version": "0.1.0-alpha.99"'));
      const other = await lawcheckAt(copy.cli, l, args);
      assert.equal(other.stdout, first.stdout);
      assert.equal(other.code, first.code);
      const versioned = packs(l);
      for (const group of Object.keys(before)) assert.notEqual(versioned[group], before[group], group);

      writeFileSync(join(copy.dir, 'package.json'), manifest);
      await lawcheckAt(copy.cli, l, args);
      assert.deepEqual(packs(l), before);
      const grammar = join(copy.dir, 'dist', 'grammars', 'tree-sitter-java.wasm');
      writeFileSync(grammar, withCustomSection(readFileSync(grammar)));
      const regrammared = await lawcheckAt(copy.cli, l, args);
      assert.equal(regrammared.stdout, first.stdout);
      assert.equal(regrammared.code, first.code);
      const after = packs(l);
      assert.notEqual(after.jvm, before.jvm);
      assert.deepEqual({ ...after, jvm: '' }, { ...before, jvm: '' });
    });
  });
});

test('test 800: two checks at once give the output of a check without the cache, and leave packs the next check takes', async () => {
  await inTemp(async (dir) => {
    const l = makeL(dir);
    const args = ['check', ...NAMED, '--json'];
    const [one, two] = await Promise.all([startLawcheck(l, args).ended, startLawcheck(l, args).ended]);
    const after = packs(l);
    rmSync(join(l, '.lawcheck', '.local'), { recursive: true, force: true });
    const cold = await lawcheck(l, args);
    for (const run of [one, two]) {
      assert.equal(run.stdout, cold.stdout);
      assert.equal(run.code, cold.code);
    }
    assert.deepEqual(packs(l), after);
    const warm = await lawcheck(l, args);
    assert.equal(warm.stdout, cold.stdout);
  });
});

test('test 88: debt, every finding and unresolved use of L outside the change', async () => {
  await inTemp(async (dir) => {
    const l = makeL(dir);
    git(l, 'checkout', '-q', '-b', 'work');
    const run = await check(l, '--full', '--base', 'main');
    const lines = run.stdout.split('\n');
    assert.equal(lines[0], 'lawcheck: PASS  nothing changed against main');
    assert.ok(lines.includes('debt (not from this change): 15 findings in 14 files, 7 unresolved uses'), run.stdout);
    assert.deepEqual(findingLines(run.stdout), FINDINGS.map((line) => line.replace('  error[', '  warning[')));
    assert.equal(run.code, 0);
    const json = await check(l, '--full', '--base', 'main', '--json');
    const document = JSON.parse(json.stdout);
    assert.equal(document.summary.unresolved, 0);
    assert.equal(document.summary.debt, 15);
    assert.ok(document.findings.every((f: any) => f.code !== 'uses-not-read'), json.stdout);
    assert.deepEqual(document.unresolved.map(unresolvedLine), UNRESOLVED);
    assert.ok(document.unresolved.every((u: any) => u.debt === true), json.stdout);
    assert.equal(json.code, 0);
  });
});

function makePnpm(dir: string, root: string, app: string): string {
  git(dir, 'init', '-q', '-b', 'main');
  write(dir, 'package.json', root);
  write(dir, 'pnpm-workspace.yaml', 'packages:\n  - packages/*\n');
  write(dir, 'packages/app/package.json', app);
  write(dir, 'packages/db/package.json', '{"name":"@x/db","version":"1.0.0","main":"src/index.ts"}\n');
  write(dir, 'packages/db/src/index.ts', 'export const db = 1;\n');
  write(dir, 'packages/app/src/a.ts', "import { db } from '@x/db';\nexport const a = db;\n");
  write(dir, '.lawcheck/law.yaml', 'lawcheck: 0.2.0\ntypes:\n  app:\n    paths: [packages/app/**]\n    may_use: []\n  db:\n    paths: [packages/db/**]\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'pnpm');
  return dir;
}

const PNPM_FINDING = 'packages/app/src/a.ts:1  error[forbidden-use]  app may not use db (packages/db/src/index.ts); its may_use is []';

test('test 2562: an import of a package of the repository that no package.json declares is a use under pnpm too, told by its lockfile or by packageManager', async () => {
  await inTemp(async (dir) => {
    const repo = makePnpm(dir, '{"name":"root","private":true}\n', '{"name":"@x/app"}\n');
    write(repo, 'pnpm-lock.yaml', "lockfileVersion: '9.0'\n");
    assert.deepEqual(findingLines((await lawcheck(repo, ['check', '--full'])).stdout), [PNPM_FINDING]);
    rmSync(join(repo, 'pnpm-lock.yaml'));
    write(repo, 'package.json', '{"name":"root","private":true,"packageManager":"pnpm@10.0.0"}\n');
    assert.deepEqual(findingLines((await lawcheck(repo, ['check', '--full'])).stdout), [PNPM_FINDING]);
  });
});

test('test 2563: a package that package.json declares by a version range stays one from the registry under pnpm', async () => {
  await inTemp(async (dir) => {
    const repo = makePnpm(dir, '{"name":"root","private":true}\n', '{"name":"@x/app","dependencies":{"@x/db":"^1.0.0"}}\n');
    write(repo, 'pnpm-lock.yaml', "lockfileVersion: '9.0'\n");
    const run = await lawcheck(repo, ['check', '--full']);
    assert.deepEqual([run.code, findingLines(run.stdout)], [0, []]);
  });
});

async function pnpmFindings(repo: string): Promise<string[]> {
  write(repo, 'pnpm-lock.yaml', "lockfileVersion: '9.0'\n");
  return findingLines((await lawcheck(repo, ['check', '--full'])).stdout);
}

test('test 2568: a builtin of Node stays one under pnpm, also when a member of the workspace has its name', async () => {
  await inTemp(async (dir) => {
    const repo = makePnpm(dir, '{"name":"root","private":true}\n', '{"name":"@x/app"}\n');
    write(repo, 'packages/db/package.json', '{"name":"events","main":"src/index.ts"}\n');
    write(repo, 'packages/app/src/a.ts', "import { db } from 'events';\nexport const a = db;\n");
    assert.deepEqual(await pnpmFindings(repo), []);
  });
});

test('test 2569: under pnpm a package.json that is no member of the workspace by its globs takes no undeclared import', async () => {
  await inTemp(async (dir) => {
    const repo = makePnpm(dir, '{"name":"root","private":true}\n', '{"name":"@x/app"}\n');
    write(repo, 'packages/db/fixtures/debug/package.json', '{"name":"debug","main":"index.ts"}\n');
    write(repo, 'packages/db/fixtures/debug/index.ts', 'export const db = 1;\n');
    write(repo, 'packages/app/src/a.ts', "import { db } from 'debug';\nexport const a = db;\n");
    git(repo, 'add', '-A');
    assert.deepEqual(await pnpmFindings(repo), []);
    write(repo, 'pnpm-workspace.yaml', 'onlyBuiltDependencies: []\n');
    assert.deepEqual(await pnpmFindings(repo), []);
  });
});

test('test 2570: under pnpm a name a member installs from outside is not the member of that name', async () => {
  await inTemp(async (dir) => {
    const repo = makePnpm(dir, '{"name":"root","private":true}\n', '{"name":"@x/app"}\n');
    write(repo, 'packages/web/package.json', '{"name":"@x/web","dependencies":{"@x/db":"^7.0.0"}}\n');
    git(repo, 'add', '-A');
    assert.deepEqual(await pnpmFindings(repo), []);
  });
});

// How another member, web, declares the three members db, and whether pnpm then links the member or installs a package of that name. A range is linked only with linkWorkspacePackages and a version that satisfies it, and catalog: stands for the range of the catalog.
const DECLARED: [string, { spec: (folder: string) => string; linking?: boolean } | null, boolean][] = [
  ['nobody', null, true],
  ['workspace:*', { spec: () => 'workspace:*' }, true],
  ['link:', { spec: (folder) => `link:../${folder}` }, true],
  ['file:', { spec: (folder) => `file:../${folder}` }, true],
  ['a range the member satisfies, linked', { spec: () => '^1.0.0', linking: true }, true],
  ['a range the member does not satisfy', { spec: () => '^7.0.0', linking: true }, false],
  ['a range the member satisfies, not linked', { spec: () => '^1.0.0' }, false],
  ['catalog:, linked', { spec: () => 'catalog:', linking: true }, true],
  ['catalog:, not linked', { spec: () => 'catalog:' }, false],
];

// What each member offers, what is imported of it, and the file that import reaches when the member is linked; null when it reaches none.
const IMPORTED: [string, object, string, string | null][] = [
  ['root', { main: 'src/index.ts' }, '@x/root', 'src/index.ts'],
  ['root', { main: 'src/index.ts' }, '@x/root/src/other', 'src/other.ts'],
  ['sub', { exports: { './sub': './src/other.ts' } }, '@x/sub', null],
  ['sub', { exports: { './sub': './src/other.ts' } }, '@x/sub/sub', 'src/other.ts'],
  ['none', {}, '@x/none', null],
  ['none', {}, '@x/none/src/other', 'src/other.ts'],
];

const IMPORTERS = ['packages/app/src/a.ts', 'src/root.ts'];

function makeShapes(dir: string, declared: (typeof DECLARED)[number][1]): string {
  const repo = makePnpm(dir, '{"name":"root","private":true}\n', '{"name":"@x/app"}\n');
  const linking = declared?.linking === true ? 'linkWorkspacePackages: true\n' : '';
  const catalog = ['root', 'sub', 'none'].map((name) => `  '@x/${name}': ^1.0.0\n`).join('');
  write(repo, 'pnpm-workspace.yaml', `packages:\n  - packages/*\n${linking}catalog:\n${catalog}`);
  for (const [name, offers] of IMPORTED) {
    write(repo, `packages/${name}/package.json`, `${JSON.stringify({ name: `@x/${name}`, version: '1.0.0', ...offers })}\n`);
    for (const file of name === 'root' ? ['index', 'other'] : ['other']) write(repo, `packages/${name}/src/${file}.ts`, 'export const v = 1;\n');
  }
  const dependencies = declared === null ? {} : Object.fromEntries(['root', 'sub', 'none'].map((name) => [`@x/${name}`, declared.spec(name)]));
  write(repo, 'packages/web/package.json', `${JSON.stringify({ name: '@x/web', dependencies })}\n`);
  const code = IMPORTED.map(([, , specifier], at) => `import { v as v${at} } from '${specifier}';\n`).join('');
  for (const file of IMPORTERS) write(repo, file, code);
  write(repo, '.lawcheck/law.yaml', 'lawcheck: 0.2.0\ntypes:\n  app:\n    paths: [packages/app/**, src/**]\n    may_use: []\n  member:\n    paths: ["packages/{db,root,sub,none}/**"]\n');
  git(repo, 'add', '-A');
  return repo;
}

test('test 2571: under pnpm an undeclared import is judged in every shape of what members declare, offer and import', async () => {
  for (const [shape, declared, linked] of DECLARED) {
    await inTemp(async (dir) => {
      const expected = IMPORTERS.flatMap((file) =>
        IMPORTED.flatMap(([name, , , target], at) => (!linked || target === null ? [] : [`${file}:${at + 1}  packages/${name}/${target}`])),
      );
      const found = (await pnpmFindings(makeShapes(dir, declared))).map((line) => line.replace(/ {2}error.*member \((.*)\); its.*/, '  $1'));
      assert.deepEqual(found, expected, shape);
    });
  }
});

test('test 2572: the globs of pnpm-workspace.yaml name members as pnpm reads them, against the package.json of a folder', async () => {
  await inTemp(async (dir) => {
    const repo = makePnpm(dir, '{"name":"root","private":true}\n', '{"name":"@x/app"}\n');
    write(repo, 'pnpm-workspace.yaml', 'packages:\n  - packages/app\n  - packages/db/**\n');
    assert.deepEqual(await pnpmFindings(repo), [PNPM_FINDING]);
    write(repo, 'packages/test/package.json', '{"name":"@x/test","main":"index.ts"}\n');
    write(repo, 'packages/test/index.ts', 'export const db = 1;\n');
    write(repo, 'packages/app/src/a.ts', "import { db } from '@x/test';\nexport const a = db;\n");
    write(repo, 'pnpm-workspace.yaml', "packages:\n  - packages/*\n  - '!**/test/**'\n");
    git(repo, 'add', '-A');
    assert.deepEqual(await pnpmFindings(repo), []);
  });
});

test('test 2573: under pnpm a member whose main lies outside its folder is judged by the file it names', async () => {
  await inTemp(async (dir) => {
    const repo = makePnpm(dir, '{"name":"root","private":true}\n', '{"name":"@x/app"}\n');
    write(repo, 'packages/db/package.json', '{"name":"@x/db","main":"../shared/db.ts"}\n');
    write(repo, 'packages/shared/db.ts', 'export const db = 1;\n');
    write(repo, '.lawcheck/law.yaml', 'lawcheck: 0.2.0\ntypes:\n  app:\n    paths: [packages/app/**]\n    may_use: []\n  db:\n    paths: [packages/db/**, packages/shared/**]\n');
    git(repo, 'add', '-A');
    assert.deepEqual(await pnpmFindings(repo), ['packages/app/src/a.ts:1  error[forbidden-use]  app may not use db (packages/shared/db.ts); its may_use is []']);
  });
});
