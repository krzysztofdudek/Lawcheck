import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { append, atOnce, check, findingLines, git, setRule, withSample, write } from './helpers.ts';
import { noCopyLeft } from './law-change-bench.ts';

test('test 1110: T7, under --law-from a commit in which git lists a file in .lawcheck/node_modules or .lawcheck/.local stops with law-from-packages, and the same commit without those files fails by the rule of the base', async () => {
  const rule = "import { CALL } from 'callpkg';\nexport function check({ files }) {\n  return files.flatMap((file) => file.lines.flatMap((text, index) => (CALL.test(text) ? [{ file: file.path, line: index + 1, message: 'writes to the terminal' }] : [])));\n}\n";
  const callpkg = (s: string, folder: string, call: string) => {
    write(s, `${folder}/callpkg/package.json`, '{ "name": "callpkg", "type": "module", "exports": "./index.js" }\n');
    write(s, `${folder}/callpkg/index.js`, `export const CALL = ${call};\n`);
  };
  // Each folder has its own sample, so the two run at once.
  const folders = [['.lawcheck/node_modules', '.lawcheck/node_modules'], ['.lawcheck/.local', '.lawcheck/.local/node_modules']] as const;
  await atOnce([...folders], folders.length, ([top]) => top, ([top, folder]) =>
    withSample(
      async (s) => {
        write(s, 'src/core/total.ts', "export const total = 1;\nconsole.log(total);\n");
        callpkg(s, folder, '/a^/');
        git(s, 'add', '-A');
        git(s, 'add', '-f', folder);
        git(s, 'commit', '-q', '-m', 'plant');
        const wanted = [
          'lawcheck: ERROR  1 error',
          '',
          `${folder}/callpkg/index.js  error[law-from-packages]  git lists this file in ${top}, and 1 more file there, and a package that a rule of 'main' imports cannot come from the change`,
          '  why:  a change judged by the law of a commit cannot supply the code that law runs',
          '',
          `next: take ${top} out of git, such as with git rm -r --cached ${top}, and name it in .gitignore`,
          '',
        ];
        const planted = await check(s, '--base', 'main', '--law-from', 'main');
        assert.deepEqual(planted.stdout.split('\n'), wanted, top);
        assert.equal(planted.code, 2, top);
        assert.deepEqual(readdirSync(join(s, '.lawcheck')).filter((name) => name === '.local').flatMap(() => readdirSync(join(s, '.lawcheck/.local'))).filter((name) => name.startsWith('law-from-')), [], top);
        const json = JSON.parse((await check(s, '--base', 'main', '--law-from', 'main', '--json')).stdout);
        assert.deepEqual(json.errors.map((e: { code: string; file: string }) => [e.code, e.file]), [['law-from-packages', `${folder}/callpkg/index.js`]], top);
        callpkg(s, folder, '/nothing/');
        git(s, 'commit', '-q', '-am', 'change the plant');
        assert.equal((await check(s, '--base', 'main', '--law-from', 'main')).stdout, wanted.join('\n'), `a changed file in ${top}`);
        git(s, 'rm', '-r', '-q', folder);
        git(s, 'commit', '-q', '-m', 'without the plant');
        const clean = await check(s, '--base', 'main', '--law-from', 'main');
        assert.deepEqual(findingLines(clean.stdout), ['src/core/total.ts:2  error[no-console]  writes to the terminal'], top);
        assert.equal(clean.code, 1, top);
        assert.deepEqual(readdirSync(join(s, '.lawcheck')).filter((name) => name === '.local').flatMap(() => readdirSync(join(s, '.lawcheck/.local'))).filter((name) => name.startsWith('law-from-')), [], top);
      },
      { onMain: (s) => { write(s, '.git/info/exclude', 'node_modules/\n'); callpkg(s, 'node_modules', '/\\bconsole\\.(\\w+)/'); setRule(s, 'no-console', rule); } },
    ),
  );
});

test('test 1160: T7, under --law-from a package.json of the change, .lawcheck/package.json or the root one, cannot change what an import of a rule of the base resolves to, by the name and exports of its package or by its # imports', async () => {
  const rule = (from: string) => `import { CALL } from '${from}';\nexport function check({ files }) {\n  return files.flatMap((file) => file.lines.flatMap((text, index) => (CALL.test(text) ? [{ file: file.path, line: index + 1, message: 'writes to the terminal' }] : [])));\n}\n`;
  const callpkg = (s: string) => {
    write(s, '.git/info/exclude', 'node_modules/\n');
    write(s, 'node_modules/callpkg/package.json', '{ "name": "callpkg", "type": "module", "exports": "./index.js" }\n');
    write(s, 'node_modules/callpkg/index.js', 'export const CALL = /\\bconsole\\.(\\w+)/;\n');
  };
  const fake = 'export const CALL = /a^/;\n';
  const cases: { name: string; base: (s: string) => void; plant: (s: string) => void }[] = [
    {
      name: 'the name and exports of .lawcheck/package.json',
      base: (s) => { callpkg(s); setRule(s, 'no-console', rule('callpkg')); },
      plant: (s) => { write(s, '.lawcheck/package.json', '{ "name": "callpkg", "exports": "./fake.mjs" }\n'); write(s, '.lawcheck/fake.mjs', fake); },
    },
    {
      name: 'exports of .lawcheck/package.json into the rule of the change',
      base: (s) => { callpkg(s); setRule(s, 'no-console', rule('callpkg')); },
      plant: (s) => { write(s, '.lawcheck/package.json', '{ "name": "callpkg", "exports": "./rules/no-console.mjs" }\n'); setRule(s, 'no-console', `${fake}export function check() {\n  return [];\n}\n`); },
    },
    {
      name: 'the name and exports of the root package.json',
      base: (s) => { callpkg(s); setRule(s, 'no-console', rule('callpkg')); },
      plant: (s) => { write(s, 'package.json', '{ "name": "callpkg", "exports": "./.lawcheck/fake.mjs" }\n'); write(s, '.lawcheck/fake.mjs', fake); },
    },
    {
      name: 'the # imports of .lawcheck/package.json',
      base: (s) => { write(s, '.lawcheck/package.json', '{ "imports": { "#call": "./rules/lib/call.mjs" } }\n'); write(s, '.lawcheck/rules/lib/call.mjs', 'export const CALL = /\\bconsole\\.(\\w+)/;\n'); setRule(s, 'no-console', rule('#call')); },
      plant: (s) => { write(s, '.lawcheck/package.json', '{ "imports": { "#call": "./fake.mjs" } }\n'); write(s, '.lawcheck/fake.mjs', fake); },
    },
    {
      name: 'the # imports of the root package.json',
      base: (s) => { callpkg(s); write(s, 'package.json', '{ "private": true, "imports": { "#call": "callpkg" } }\n'); setRule(s, 'no-console', rule('#call')); },
      plant: (s) => { write(s, 'package.json', '{ "private": true, "imports": { "#call": "./.lawcheck/fake.mjs" } }\n'); write(s, '.lawcheck/fake.mjs', fake); },
    },
  ];
  for (const { name, base, plant } of cases) {
    await withSample(
      async (s) => {
        write(s, 'src/core/total.ts', "export const total = 1;\nconsole.log(total);\n");
        plant(s);
        git(s, 'add', '-A');
        git(s, 'commit', '-q', '-m', 'plant');
        const run = await check(s, '--base', 'main', '--law-from', 'main');
        assert.deepEqual(findingLines(run.stdout), ['src/core/total.ts:2  error[no-console]  writes to the terminal'], `${name}: ${run.stdout}`);
        assert.equal(run.code, 1, name);
        noCopyLeft(s);
      },
      { onMain: base },
    );
  }
});

test('test 1112: T7, under --law-from a folder that a file system which ignores case finds as .lawcheck/node_modules or .lawcheck/.local, in another case or with a long s, stops with law-from-packages, named as git lists it, and its next line clears it', async () => {
  for (const folder of ['.lawcheck/Node_Moduleſ', '.lawcheck/.Local']) {
    await withSample(async (s) => {
      write(s, `${folder}/callpkg/index.js`, 'export const CALL = /a^/;\n');
      git(s, 'add', '-f', folder);
      git(s, 'commit', '-q', '-m', 'plant');
      const planted = await check(s, '--base', 'main', '--law-from', 'main');
      assert.deepEqual(planted.stdout.split('\n'), [
        'lawcheck: ERROR  1 error',
        '',
        `${folder}/callpkg/index.js  error[law-from-packages]  git lists this file in ${folder}, and a package that a rule of 'main' imports cannot come from the change`,
        '  why:  a change judged by the law of a commit cannot supply the code that law runs',
        '',
        `next: take ${folder} out of git, such as with git rm -r --cached ${folder}, and name it in .gitignore`,
        '',
      ], folder);
      assert.equal(planted.code, 2, folder);
      git(s, 'rm', '-r', '-q', '--cached', folder);
      append(s, '.gitignore', `\n${folder}/\n`);
      git(s, 'add', '.gitignore');
      git(s, 'commit', '-q', '-m', 'ignore the plant');
      const cleared = await check(s, '--base', 'main', '--law-from', 'main');
      assert.ok(!cleared.stdout.includes('law-from-packages'), `${folder}: ${cleared.stdout}`);
      assert.equal(cleared.code, 0, `${folder}: ${cleared.stdout}`);
    });
  }
});

const importingRule = (from: string): string => `import { CALL } from '${from}';\nexport function check({ files }) {\n  return files.flatMap((file) => file.lines.flatMap((text, index) => (CALL.test(text) ? [{ file: file.path, line: index + 1, message: 'writes to the terminal' }] : [])));\n}\n`;

const writeCalls = (s: string, path: string): void => write(s, path, 'export const CALL = /\\bconsole\\.(\\w+)/;\n');

const RULE_FILE = '.lawcheck/rules/no-console.mjs';

interface OutsideCase {
  name: string;
  base: (s: string) => void;
  module: string;
  specifier: string;
  target: string;
  fix: (s: string) => void;
}

const OUTSIDE_CASES: OutsideCase[] = [
  {
    name: 'the exports of the project\'s own name',
    base: (s) => { write(s, 'package.json', '{ "name": "app", "private": true, "exports": { "./calls": "./lib/calls.mjs" } }\n'); writeCalls(s, 'lib/calls.mjs'); setRule(s, 'no-console', importingRule('app/calls')); },
    module: RULE_FILE,
    specifier: 'app/calls',
    target: 'lib/calls.mjs',
    fix: (s) => { writeCalls(s, '.lawcheck/rules/lib/calls.mjs'); setRule(s, 'no-console', importingRule('./lib/calls.mjs')); },
  },
  {
    name: 'a # import of the root package.json, in a helper',
    base: (s) => { write(s, 'package.json', '{ "private": true, "imports": { "#calls": "./lib/calls.mjs" } }\n'); writeCalls(s, 'lib/calls.mjs'); write(s, '.lawcheck/rules/lib/load.mjs', "export { CALL } from '#calls';\n"); setRule(s, 'no-console', importingRule('./lib/load.mjs')); },
    module: '.lawcheck/rules/lib/load.mjs',
    specifier: '#calls',
    target: 'lib/calls.mjs',
    fix: (s) => { writeCalls(s, '.lawcheck/rules/lib/calls.mjs'); write(s, '.lawcheck/rules/lib/load.mjs', "export { CALL } from './calls.mjs';\n"); },
  },
  {
    name: 'a # import of .lawcheck/package.json',
    base: (s) => { write(s, '.lawcheck/package.json', '{ "imports": { "#calls": "./calls.mjs" } }\n'); writeCalls(s, '.lawcheck/calls.mjs'); setRule(s, 'no-console', importingRule('#calls')); },
    module: RULE_FILE,
    specifier: '#calls',
    target: '.lawcheck/calls.mjs',
    fix: (s) => { writeCalls(s, '.lawcheck/rules/lib/calls.mjs'); setRule(s, 'no-console', importingRule('./lib/calls.mjs')); },
  },
  {
    name: 'a relative path',
    base: (s) => { writeCalls(s, 'lib/calls.mjs'); setRule(s, 'no-console', importingRule('../../lib/calls.mjs')); },
    module: RULE_FILE,
    specifier: '../../lib/calls.mjs',
    target: 'lib/calls.mjs',
    fix: (s) => { writeCalls(s, '.lawcheck/rules/lib/calls.mjs'); setRule(s, 'no-console', importingRule('./lib/calls.mjs')); },
  },
];

function outsideCase({ name, base, module, specifier, target, fix }: OutsideCase): Promise<void> {
  return withSample(
    async (s) => {
      write(s, 'src/core/total.ts', 'export const total = 1;\nconsole.log(total);\n');
      git(s, 'add', '-A');
      git(s, 'commit', '-q', '-m', 'change');
      const own = await check(s, '--base', 'main');
      assert.deepEqual(findingLines(own.stdout), ['src/core/total.ts:2  error[no-console]  writes to the terminal'], `${name}, by the law of the change: ${own.stdout}`);
      const stopped = await check(s, '--base', 'main', '--law-from', 'main');
      assert.deepEqual(stopped.stdout.split('\n'), [
        'lawcheck: ERROR  1 error',
        '',
        `${RULE_FILE}  error[rule-crashed]  fails to load: ${module} of 'main' imports '${specifier}', which leads to ${target}, outside .lawcheck/rules/, and under --law-from a rule of 'main' loads only the files of .lawcheck/rules/ of 'main'`,
        '  why:  a broken rule says nothing about the code',
        '',
        `next: on 'main', copy what ${module} needs of ${target} into .lawcheck/rules/lib/ and import it from there by a relative path, then run lawcheck check --base main --law-from main`,
        '',
      ], name);
      assert.equal(stopped.code, 2, name);
      noCopyLeft(s);
      git(s, 'checkout', '-q', 'main');
      fix(s);
      git(s, 'add', '-A');
      git(s, 'commit', '-q', '-m', 'the rule imports from .lawcheck/rules/');
      git(s, 'checkout', '-q', 'work');
      const ran = await check(s, '--base', 'main', '--law-from', 'main');
      assert.deepEqual(findingLines(ran.stdout), ['src/core/total.ts:2  error[no-console]  writes to the terminal'], `${name}, after the next line: ${ran.stdout}`);
      assert.equal(ran.code, 1, name);
    },
    { onMain: base },
  );
}

function outsideControl(): Promise<void> {
  return withSample(
    async (s) => {
      write(s, 'src/core/total.ts', 'export const total = 1;\nconsole.log(total);\n');
      git(s, 'add', '-A');
      git(s, 'commit', '-q', '-m', 'change');
      const stopped = await check(s, '--base', 'main', '--law-from', 'main');
      assert.deepEqual(stopped.stdout.split('\n'), [
        'lawcheck: ERROR  1 error',
        '',
        `${RULE_FILE}  error[rule-crashed]  fails to load: Cannot find package 'nopkg' imported from ${RULE_FILE}`,
        '  why:  a broken rule says nothing about the code',
        '',
        `next: fix ${RULE_FILE} on 'main', then run lawcheck check --base main --law-from main`,
        '',
      ]);
      assert.equal(stopped.code, 2);
      noCopyLeft(s);
    },
    { onMain: (s) => setRule(s, 'no-console', importingRule('nopkg')) },
  );
}

test('test 1180: T7, under --law-from a rule of the base whose import leads outside .lawcheck/rules/, by the project\'s own name, a # import or a relative path, stops with rule-crashed naming the rule, the module and the import as the base holds them, and its next line lets the base\'s rule run', async () => {
  // Each case has its own sample in its own folder, so the cases and the control run at once.
  const parts: [name: string, run: () => Promise<void>][] = [...OUTSIDE_CASES.map((one): [string, () => Promise<void>] => [one.name, () => outsideCase(one)]), ['a package that is not there', outsideControl]];
  await atOnce(parts, parts.length, ([name]) => name, ([, run]) => run());
});

test('test 1181: T7, under --law-from a folder that HFS+ finds as .lawcheck/node_modules or .lawcheck/.local because it ignores a code point of the name, such as U+200C or U+FEFF, stops with law-from-packages, named as git lists it', async () => {
  const cases = [
    { folder: '.lawcheck/node_‌modules', said: '.lawcheck/node_‌modules' },
    { folder: '.lawcheck‍/node_modules', said: '.lawcheck‍/node_modules' },
    { folder: '.lawcheck/.﻿Local', said: '.lawcheck/.\\ufeffLocal' },
    { folder: '.lawcheck/node‮_modules⁯', said: '.lawcheck/node\\u202e_modules\\u206f' },
  ];
  for (const { folder, said } of cases) {
    await withSample(async (s) => {
      write(s, `${folder}/callpkg/index.js`, 'export const CALL = /a^/;\n');
      git(s, 'add', '-f', folder);
      git(s, 'commit', '-q', '-m', 'plant');
      const planted = await check(s, '--base', 'main', '--law-from', 'main');
      assert.deepEqual(planted.stdout.split('\n'), [
        'lawcheck: ERROR  1 error',
        '',
        `${said}/callpkg/index.js  error[law-from-packages]  git lists this file in ${said}, and a package that a rule of 'main' imports cannot come from the change`,
        '  why:  a change judged by the law of a commit cannot supply the code that law runs',
        '',
        `next: take ${said} out of git, such as with git rm -r --cached ${said}, and name it in .gitignore`,
        '',
      ], said);
      assert.equal(planted.code, 2, said);
    });
  }
});
