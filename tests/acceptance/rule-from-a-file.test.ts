import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { check, findingLines, lawcheck, withSample, write } from './helpers.ts';
import { BREAK, draft, held, lawText } from './law-folders.ts';

const RAW = "export const check = ({ files }) => files.flatMap((file) => file.lines.flatMap((text, at) => (text.includes('console.log') ? [{ file: file.path, line: at + 1, message: 'writes to the terminal' }] : [])));\n";

test('test 1962: try --rule-file runs a rule no law holds on the files of --types, with no why line and each finding an error, and .lawcheck/ stays as it was', async () => {
  await withSample(async (s) => {
    write(s, 'drafts/no-log.mjs', RAW);
    write(s, 'src/core/total.ts', BREAK);
    const before = held(s);
    const run = await lawcheck(s, ['try', '--rule-file', 'drafts/no-log.mjs', '--types', 'library']);
    assert.match(run.stdout, /^lawcheck: try no-log \(script rule in drafts\/no-log\.mjs, not in the law\) {2}2 findings in 2 of \d+ files\n\nsrc\/core\/price\.ts:2 {2}error\[no-log\] {2}writes to the terminal\nsrc\/core\/total\.ts:2 {2}error\[no-log\] {2}writes to the terminal\n$/, run.stdout);
    assert.equal(run.code, 1);
    write(s, 'src/core/kept.ts', 'console.log(1); // lawcheck-waive no-log -- the id stands in no law\n');
    const kept = await lawcheck(s, ['try', '--rule-file', 'drafts/no-log.mjs', 'src/core/kept.ts']);
    assert.match(kept.stdout, / {2}nothing found in 1 file, 1 waived$/m, kept.stdout);
    const json = JSON.parse((await lawcheck(s, ['try', '--rule-file', 'drafts/no-log.mjs', 'src/core/total.ts', '--json'])).stdout);
    assert.deepEqual([json.rule, json.rule_file, json.types, json.law], ['no-log', 'drafts/no-log.mjs', null, null]);
    assert.deepEqual(held(s), before);
  });
});

test('test 1963: try --rule-file gives what the rule gives once the law lists it, with its why, its status, its waivers and a helper of lib/', async () => {
  await withSample(async (s) => {
    write(s, '.lawcheck/rules/lib/word.mjs', "export const WORD = 'console.log';\n");
    write(s, 'drafts/no-console.mjs', `import { WORD } from './lib/word.mjs';\n${RAW.replace("'console.log'", 'WORD')}`);
    write(s, 'src/core/total.ts', `${BREAK}console.log(2); // lawcheck-waive no-console -- kept\n`);
    const tried = await lawcheck(s, ['try', '--rule-file', 'drafts/no-console.mjs', 'src/core/total.ts']);
    assert.deepEqual(tried.stdout.split('\n'), [
      'lawcheck: try no-console (script rule in drafts/no-console.mjs, enforced)  1 finding in 1 of 1 file, 1 waived',
      '',
      'src/core/total.ts:2  error[no-console]  writes to the terminal',
      '  why:  Only the command layer writes to the terminal.',
      '',
    ]);
    write(s, '.lawcheck/rules/no-console.mjs', readFileSync(join(s, 'drafts/no-console.mjs'), 'utf8'));
    const listed = await lawcheck(s, ['try', 'no-console', 'src/core/total.ts']);
    assert.deepEqual(findingLines(listed.stdout), findingLines(tried.stdout));
  });
});

test('test 1964: try --rule-file does not look at another rule file, takes the law and lib/ of --law, and --types takes a rule of the law that no type lists', async () => {
  await withSample(async (s) => {
    write(s, 'src/core/total.ts', BREAK);
    write(s, '.lawcheck/rules/unfinished.mjs', 'export const check = (\n');
    write(s, 'drafts/no-log.mjs', RAW);
    const run = await lawcheck(s, ['try', '--rule-file', 'drafts/no-log.mjs', '--types', 'source']);
    assert.match(run.stdout, /3 findings in 3 of/, run.stdout);
    draft(s, 'drafts/law', lawText({ rules: '  no-console:\n    why: From the folder.\n' }).replace('    rules: [no-console]\n', ''));
    const folder = await lawcheck(s, ['try', 'no-console', '--types', 'library', '--law', 'drafts/law']);
    assert.match(folder.stdout, /why:  From the folder\./, folder.stdout);
  });
});

test('test 1965: what try refuses about --rule-file and --types, each in its own words', async () => {
  await withSample(async (s) => {
    write(s, 'drafts/no-log.mjs', RAW);
    write(s, 'drafts/words.md', 'Say it.\n');
    write(s, 'drafts/Bad_Name.mjs', RAW);
    write(s, 'drafts/forbidden-use.mjs', RAW);
    const refusals: [string[], string][] = [
      [['--rule-file', 'drafts/words.md', 'src'], '--rule-file takes a script rule (.mjs); a reviewer rule needs its why from a law, so try it with --law <folder>'],
      [['--rule-file', 'drafts/no-log.mjs'], 'say what to try it on: paths, --types <ids>, or --project for a rule about the whole project'],
      [['--rule-file', 'drafts/no-log.mjs', 'src', '--types', 'library'], 'name the files by --types or by paths, not both'],
      [['--rule-file', 'drafts/Bad_Name.mjs', 'src'], "the id of a rule is the name of its file, and 'Bad_Name' is not kebab-case"],
      [['--rule-file', 'drafts/forbidden-use.mjs', 'src'], "'forbidden-use' is a code of Lawcheck and can be the id of no rule; rename the file"],
      [['--rule-file', 'drafts/no-log.mjs', '--types', 'libary'], "the law has no type 'libary' (did you mean 'library'?)"],
    ];
    for (const [args, message] of refusals) {
      const run = await lawcheck(s, ['try', ...args]);
      assert.equal(run.stdout.split('\n')[2], `error[usage]  ${message}`, args.join(' '));
      assert.equal(run.code, 2);
    }
  });
});

test('test 1982: --types is refused for a type with no file and for a reviewer rule, whose words name --law again', async () => {
  await withSample(async (s) => {
    write(s, 'drafts/no-log.mjs', RAW);
    draft(s, 'drafts/law', `${lawText({ rules: '  tone:\n    why: Messages say what to do.\n' }).replace('[no-console]', '[tone]')}  none:\n    paths: ["none/**"]\n`, null);
    write(s, 'drafts/law/rules/tone.md', 'Every message says what to do.\n');
    const refusals: [string[], string][] = [
      [['--rule-file', 'drafts/no-log.mjs', '--types', 'none', '--law', 'drafts/law'], 'no file has the type none'],
      [['tone', '--types', 'library', '--law', 'drafts/law'], '--types goes only with a script rule, since a reviewer rule makes one call for each file you name: lawcheck try tone <file>... --law <folder>'],
    ];
    for (const [args, message] of refusals) {
      const run = await lawcheck(s, ['try', ...args]);
      assert.equal(run.stdout.split('\n')[2], `error[usage]  ${message}`, args.join(' '));
    }
  });
});

test('test 1966: an error of a rule from a file names the file given, a missing one too, and the next line runs the same command', async () => {
  await withSample(async (s) => {
    write(s, 'drafts/no-log.mjs', "export const check = () => { throw new Error('boom'); };\n");
    const run = await lawcheck(s, ['try', '--rule-file', 'drafts/no-log.mjs', 'src/core/price.ts']);
    assert.match(run.stdout, /^drafts\/no-log\.mjs {2}error\[rule-crashed\] {2}throws on src\/core\/price\.ts: boom$/m, run.stdout);
    assert.ok(run.stdout.trimEnd().endsWith('next: fix drafts/no-log.mjs, then run lawcheck try --rule-file drafts/no-log.mjs src/core/price.ts'), run.stdout);
    const missing = await lawcheck(s, ['try', '--rule-file', 'drafts/none.mjs', 'src']);
    assert.match(missing.stdout, /^drafts\/none\.mjs {2}error\[file-unreadable\]/m, missing.stdout);
  });
});

test('test 1967: a rule file that is a symbolic link is not read', async () => {
  await withSample(async (s, dir) => {
    write(dir, 'outside.mjs', RAW);
    write(s, 'drafts/keep.txt', 'x');
    symlinkSync(join(dir, 'outside.mjs'), join(s, 'drafts/no-log.mjs'));
    const run = await lawcheck(s, ['try', '--rule-file', 'drafts/no-log.mjs', 'src']);
    assert.equal(run.stdout.split('\n')[2], 'error[usage]  --rule-file names drafts/no-log.mjs, a symbolic link, and Lawcheck reads no rule through one', run.stdout);
  });
});
