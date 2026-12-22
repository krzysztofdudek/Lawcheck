import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { append, git, inTemp, LAW, lawcheck, read, setRule, withSample, write } from './helpers.ts';
import { refusedStarts } from './spawn-refused.ts';
import { eachBeforeTheNext, withUnsupportedPath } from './two-faults.ts';

const nextOf = (stdout: string): string => stdout.split('\n').find((line) => line.startsWith('next: '))!.slice('next: '.length);
const tooLong = (code: string): string => `run git --version here to see whether the system starts it, then run lawcheck check again; ${code} means that an argument such as --base, or the environment, is too long`;

// A base this long passes what Linux, macOS and Windows each take for one program's arguments; Windows names its refusal ENAMETOOLONG.
test('test 1880: a git that the system cannot start ends the run as no-git, in check and in doctor', async () => {
  await withSample(async (s) => {
    write(s, '.lawcheck/config.yaml', `base: ${'a'.repeat(1_040_000)}\n`);
    const run = await lawcheck(s, ['check']);
    assert.equal(run.code, 2);
    const said = /\nerror\[no-git\]  git cannot be started \((E2BIG|ENAMETOOLONG)\)\n/.exec(run.stdout);
    assert.ok(said, run.stdout);
    assert.equal(nextOf(run.stdout), tooLong(said[1]!));
    const doctor = await lawcheck(s, ['doctor']);
    assert.equal(doctor.code, 2);
    assert.match(doctor.stdout, /\nfail  base  git cannot be started \((E2BIG|ENAMETOOLONG)\)\n/);
  });
});

test('test 1889: a system with no file handle or process left for git ends the run as no-git, with no stack trace', async () => {
  await withSample(async (s) => {
    for (const code of ['EAGAIN', 'EMFILE', 'ENFILE']) {
      const run = await lawcheck(s, ['check'], refusedStarts(code));
      assert.equal(run.code, 2, run.stdout + run.stderr);
      assert.ok(run.stdout.includes(`\nerror[no-git]  git cannot be started (${code})\n`), run.stdout);
      assert.equal(nextOf(run.stdout), `run git --version here to see whether the system starts it, then run lawcheck check again`);
    }
  });
});

test('test 1881: the JSON of a run that could not judge says result error and holds an empty list of findings', async () => {
  await withSample(async (s) => {
    append(s, '.lawcheck/law.yaml', 'rulez: {}\n');
    const run = await lawcheck(s, ['check', '--json']);
    const document = JSON.parse(run.stdout);
    assert.equal(document.schema, 'lawcheck-error/1');
    assert.equal(document.result, 'error');
    assert.deepEqual(document.findings, []);
  });
});

test('test 1882: a key written twice names the line of the first one, in the law and in the config', async () => {
  await withSample(async (s) => {
    const first = LAW.split('\n').indexOf('types:') + 1;
    append(s, '.lawcheck/law.yaml', 'types: {}\n');
    const law = await lawcheck(s, ['check']);
    assert.ok(law.stdout.includes(`error[law-invalid]  the key 'types' stands twice, first on line ${first}; keep one of the two\n`), law.stdout);
    write(s, '.lawcheck/law.yaml', LAW);
    write(s, '.lawcheck/config.yaml', 'runner: npx\nrunner: npx\n');
    const config = await lawcheck(s, ['check']);
    assert.ok(config.stdout.includes("config.yaml:2  error[config-invalid]  the key 'runner' stands twice, first on line 1; keep one of the two\n"), config.stdout);
  });
});

test('test 1883: a law past its limits at the commit of --law-from sends the reader to another commit', async () => {
  await withSample(async (s) => {
    write(s, '.lawcheck/law.yaml', `${LAW}# ${'x'.repeat(1_100_000)}\n`);
    git(s, 'commit', '-q', '-am', 'large');
    write(s, '.lawcheck/law.yaml', LAW);
    const run = await lawcheck(s, ['check', '--law-from', 'HEAD']);
    assert.equal(nextOf(run.stdout), 'pass --law-from with a commit whose law keeps its limits (1 MiB, 10,000 rules and 1,000 types)');
  });
});

test('test 1884: a finding whose file is no path says what it is and which file it came for', async () => {
  await withSample(async (s) => {
    setRule(s, 'no-console', "export const check = () => [{ message: 'm', file: {} }];\n");
    const run = await lawcheck(s, ['check', '--full']);
    assert.match(run.stdout, /error\[rule-crashed\]  returns a finding whose file is an object, not a path, for src\/\S+\n/);
  });
});

test('test 1885: explain of a binary file under required says that no rule judges it', async () => {
  await withSample(async (s) => {
    append(s, '.lawcheck/law.yaml', 'required: ["assets/**"]\n');
    write(s, 'assets/logo.bin', new Uint8Array([97, 0, 98]));
    git(s, 'add', '-A');
    const run = await lawcheck(s, ['explain', 'assets/logo.bin']);
    assert.equal(run.stdout, 'assets/logo.bin\n  type:  none: it is binary, so no rule judges it\n');
  });
});

test('test 1886: try and explain read the declarations check keeps, and write none', async () => {
  await withSample(async (s) => {
    write(s, '.lawcheck/law.yaml', 'lawcheck: 0.1.0\nrules:\n  reads:\n    why: A rule that reads the uses of its files.\n  paired:\n    why: A rule whose companion reads the uses of the judged file.\n    companion: .lawcheck/rules/lib/used.mjs\ntypes:\n  java:\n    about: The classes.\n    paths: ["java/**"]\n    rules: [reads, paired]\n');
    for (const rule of ['no-console', 'no-todo']) rmSync(join(s, `.lawcheck/rules/${rule}.mjs`));
    setRule(s, 'reads', 'export async function check({ files }) {\n  for (const file of files) await file.uses();\n  return [];\n}\n');
    write(s, '.lawcheck/rules/paired.md', 'The class fits the classes it uses.\n');
    write(s, '.lawcheck/rules/lib/used.mjs', 'export async function companion({ file }) {\n  await file.uses();\n  return [];\n}\n');
    write(s, '.lawcheck/config.yaml', 'reviewer:\n  provider: ollama\n  model: none\n');
    write(s, 'java/A.java', 'package a;\nclass A { B b; }\n');
    write(s, 'java/B.java', 'package a;\nclass B {}\n');
    git(s, 'add', '-A');
    for (const args of [['try', 'reads', 'java'], ['try', 'paired', 'java/A.java', '--dry-run'], ['explain', 'java/A.java'], ['explain', '--rule', 'paired']]) {
      const run = await lawcheck(s, args);
      assert.equal(run.code, 0, run.stdout);
      assert.equal(existsSync(join(s, '.lawcheck/.local/readers')), false, args.join(' '));
    }
    await lawcheck(s, ['check', '--full']);
    assert.equal(existsSync(join(s, '.lawcheck/.local/readers/jvm')), true);
  });
});

test('test 1887: try on a root no rule can run on keeps the whole next step', async () => {
  const next = "next: move the repository, or Lawcheck itself, to a path with no * or backslash, then run lawcheck try again; Lawcheck grants a rule read access to its own folder for the readers it ships, so that path must be as plain as the root";
  await withUnsupportedPath(next, (fault) => eachBeforeTheNext([fault], () => ['try', 'no-console', 'src/core/tax.ts']));
});

test('test 1888: init on a law git ignores shows the command that names the line, in its JSON too', async () => {
  await inTemp(async (dir) => {
    git(dir, 'init', '-q');
    write(dir, '.gitignore', '.lawcheck/\n');
    const run = await lawcheck(dir, ['init', '--json']);
    assert.match(JSON.parse(run.stdout).next.text, /^git ignores \.lawcheck\/law\.yaml, so remove the line that ignores it, which git check-ignore -v \.lawcheck\/law\.yaml shows, then describe your first file type/);
    assert.ok(read(dir, '.lawcheck/law.yaml').length > 0);
  });
});
