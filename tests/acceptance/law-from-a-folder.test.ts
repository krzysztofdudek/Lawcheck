import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { check, findingLines, git, inTemp, lawcheck, NO_CONSOLE, startLawcheck, withSample, write } from './helpers.ts';
import { withFake } from './fake-reviewer.ts';

const NOTE = 'note: the law in drafts/law judged this run, not .lawcheck/law.yaml, and nothing was recorded';

// Every file and folder of .lawcheck/ with its bytes, the reader cache included.
function held(s: string): Record<string, string> {
  const top = join(s, '.lawcheck');
  if (!existsSync(top)) return {};
  const out: Record<string, string> = {};
  for (const entry of readdirSync(top, { recursive: true, withFileTypes: true })) {
    const full = join(entry.parentPath, entry.name);
    out[relative(top, full).split(sep).join('/')] = entry.isFile() ? readFileSync(full, 'base64') : lstatSync(full).isSymbolicLink() ? 'link' : 'folder';
  }
  return out;
}

function lawText({ rules = '  no-console:\n    why: Only the command layer writes to the terminal.\n', mayUse = '' } = {}): string {
  return `lawcheck: 0.1.0\n${rules === '' ? '' : `rules:\n${rules}`}types:\n  library:\n    about: Code the commands call.\n    paths: ["src/core/**"]\n${rules === '' ? '' : '    rules: [no-console]\n'}${mayUse}  command:\n    about: The command layer.\n    paths: ["src/cli/**"]\n`;
}

function draft(s: string, folder: string, law = lawText(), rule: string | null = NO_CONSOLE): void {
  write(s, `${folder}/law.yaml`, law);
  if (rule !== null) write(s, `${folder}/rules/no-console.mjs`, rule);
}

const BREAK = 'export const total = 1;\nconsole.log(total);\n';

test('test 1950: check --law judges the change and the debt by the law of a folder, names that law, and its missing uses are warnings in debt', async () => {
  await inTemp(async (s) => {
    git(s, 'init', '-q', '-b', 'main');
    write(s, 'src/api/orders.ts', 'export const orders = 1;\n');
    write(s, 'src/api/users.ts', 'export const users = 1;\n');
    write(s, 'src/core/one.ts', 'export const one = 1;\n');
    write(s, '.gitignore', 'drafts/\n');
    write(s, 'src/db/pool.ts', "import { one } from '../core/one.js';\n\nimport { orders } from '../api/orders.js';\nimport { users } from '../api/users.js';\nexport const pool = [one, orders, users];\n");
    git(s, 'add', '-A');
    git(s, 'commit', '-q', '-m', 'code');
    write(s, 'src/api/orders.ts', 'export const orders = 2;\n');
    write(s, 'src/core/one.ts', 'export const one = 2;\n');
    write(s, 'drafts/law/law.yaml', 'lawcheck: 0.1.0\ntypes:\n  api:\n    paths: ["src/api/**"]\n    may_use: [api, core]\n  core:\n    paths: ["src/core/**"]\n  db:\n    paths: ["src/db/**"]\n    may_use: [db, core]\n');
    const run = await check(s, '--law', 'drafts/law', '--full', '--base', 'main');
    assert.deepEqual(run.stdout.split('\n'), [
      'lawcheck: PASS  2 changed files (against main)',
      NOTE,
      '',
      'debt (outside this change): 2 findings in 1 file',
      'src/db/pool.ts:3  warning[forbidden-use]  db may not use api (src/api/orders.ts); its may_use is [db, core]',
      "  why:  a type's may_use names every type its files may use",
      'src/db/pool.ts:4  warning[forbidden-use]  db may not use api (src/api/users.ts); its may_use is [db, core]',
      '',
    ]);
    assert.equal(run.code, 0);
  });
});

test('test 1951: T7, after check and try under --law .lawcheck/ holds the same files with the same bytes, a missing review is a warning, and no pass is recorded', async () => {
  await withSample(
    async (s) => {
      draft(s, 'drafts/law', `${lawText({ mayUse: '    may_use: [library]\n' })}`.replace('rules:\n', 'rules:\n  clear:\n    why: Messages say what to do.\n').replace('rules: [no-console]', 'rules: [no-console, clear]'));
      write(s, 'drafts/law/rules/clear.md', 'Every message says what to do.\n');
      write(s, 'src/core/total.ts', BREAK);
      const before = held(s);
      const run = await check(s, '--law', 'drafts/law', '--base', 'main');
      assert.ok(findingLines(run.stdout).includes('src/core/total.ts  warning[not-reviewed]  clear has no verdict for this content'), run.stdout);
      assert.deepEqual(held(s), before);
      const json = JSON.parse((await check(s, '--law', 'drafts/law', '--base', 'main', '--json')).stdout);
      assert.equal(json.scope.law, 'drafts/law');
      assert.equal(json.reviews.passes_recorded, 0);
      const tried = await lawcheck(s, ['try', 'no-console', '--law', 'drafts/law', '--json']);
      assert.deepEqual([tried.code, JSON.parse(tried.stdout).law], [1, 'drafts/law']);
      await withFake(async (fake) => {
        const env = { LAWCHECK_REVIEWER_PROVIDER: 'openai', LAWCHECK_REVIEWER_MODEL: 'm', LAWCHECK_REVIEWER_ENDPOINT: fake.url, LAWCHECK_REVIEWER_KEY: 'k' };
        const asked = await lawcheck(s, ['try', 'clear', 'src/core/total.ts', '--law', 'drafts/law'], env);
        assert.match(asked.stdout, /^lawcheck: try clear \(reviewer rule, enforced\)/, asked.stdout);
      });
      assert.deepEqual(held(s), before);
    },
    { onMain: (s) => write(s, 'src/cli/use.ts', "import '../core/total.js';\n") },
  );
});

test('test 1952: T7, a run under --law that is killed while its rule runs leaves .lawcheck/ with the same files and bytes', async () => {
  await withSample(async (s) => {
    draft(s, 'drafts/law', lawText(), 'export function check() {\n  for (;;) {}\n}\n');
    const local = join(s, '.lawcheck/.local');
    const copies = () => (existsSync(local) ? readdirSync(local).filter((name) => name.startsWith('law-from-')) : []);
    const files = () => Object.fromEntries(Object.entries(held(s)).filter(([, bytes]) => bytes !== 'folder'));
    const before = files();
    // A killed run may leave the folder that held its copy, empty.
    const running = startLawcheck(s, ['check', '--law', 'drafts/law', '--full'], { writes: ['.lawcheck/.local/'] });
    const deadline = Date.now() + 60_000;
    while (copies().length === 0 && Date.now() < deadline) await new Promise((done) => setTimeout(done, 20));
    assert.equal(copies().length, 1, 'the run made its copy');
    running.kill('SIGKILL');
    assert.equal((await running.ended).signal, 'SIGKILL');
    while (copies().length > 0 && Date.now() < deadline) await new Promise((done) => setTimeout(done, 20));
    assert.deepEqual(copies(), []);
    assert.deepEqual(files(), before);
  });
});

test('test 1953: runs at once with other folders, in a repository with no law, each judge by their own folder and leave no .lawcheck behind', async () => {
  await inTemp(async (s) => {
    git(s, 'init', '-q', '-b', 'main');
    write(s, 'src/core/total.ts', BREAK);
    const names = ['one', 'two', 'three', 'four'];
    for (const name of names) {
      draft(s, `drafts/${name}`, lawText(), `export const check = ({ files }) => files.map((file) => ({ file: file.path, message: '${name}' }));\n`);
    }
    const runs = await Promise.all(names.map((name) => lawcheck(s, ['check', '--law', `drafts/${name}`, '--full'], {}, { expect: { writes: ['.lawcheck/', '.lawcheck/.local/'] } })));
    for (const [at, run] of runs.entries()) {
      assert.deepEqual(findingLines(run.stdout), [`src/core/total.ts  error[no-console]  ${names[at]}`], run.stdout);
    }
    assert.ok(!existsSync(join(s, '.lawcheck')));
    // A killed run leaves the folders that held its copy, empty, and the next run takes them away.
    mkdirSync(join(s, '.lawcheck/.local'), { recursive: true });
    await lawcheck(s, ['check', '--law', 'drafts/one', '--full'], {}, { expect: { writes: ['.lawcheck/', '.lawcheck/.local/'] } });
    assert.ok(!existsSync(join(s, '.lawcheck')));
  });
});

test('test 1954: --law takes a folder outside the repository and .lawcheck itself, and changes neither', async () => {
  await withSample(async (s, dir) => {
    write(s, 'src/core/total.ts', BREAK);
    draft(dir, 'outside');
    const before = held(s);
    for (const folder of ['../outside', '.lawcheck']) {
      const run = await check(s, '--law', folder, '--base', 'main');
      assert.ok(findingLines(run.stdout).includes('src/core/total.ts:2  error[no-console]  writes to the terminal with console.log'), `${folder}: ${run.stdout}`);
    }
    assert.deepEqual(held(s), before);
  });
});

test('test 1961: --law takes a folder inside .lawcheck/, named from the root of the file system, and changes nothing there', async () => {
  await withSample(async (s) => {
    write(s, 'src/core/total.ts', BREAK);
    draft(s, '.lawcheck/draft');
    const before = held(s);
    const run = await check(s, '--law', join(s, '.lawcheck/draft'), '--base', 'main');
    assert.ok(findingLines(run.stdout).includes('src/core/total.ts:2  error[no-console]  writes to the terminal with console.log'), run.stdout);
    assert.deepEqual(held(s), before);
  });
});

test('test 1955: under --law a rule file that is a symbolic link is not read, and a law.yaml that is one shows none of its text', async () => {
  await withSample(async (s, dir) => {
    draft(s, 'drafts/law', lawText(), null);
    write(dir, 'secret.mjs', "export const check = () => [];\n");
    write(s, 'drafts/law/rules/lib/keep.mjs', '');
    symlinkSync(join(dir, 'secret.mjs'), join(s, 'drafts/law/rules/no-console.mjs'));
    const run = await check(s, '--law', 'drafts/law', '--full');
    assert.equal(run.code, 2);
    assert.match(run.stdout, /^drafts\/law\/law\.yaml:3 {2}error\[rule-missing-file\] .*drafts\/law\/rules\/no-console\.mjs is a symbolic link/m, run.stdout);
    write(dir, 'linked.yaml', 'hidden: words\n');
    write(s, 'drafts/two/rules/lib/keep.mjs', '');
    symlinkSync(join(dir, 'linked.yaml'), join(s, 'drafts/two/law.yaml'));
    const linked = await check(s, '--law', 'drafts/two', '--full');
    assert.equal(linked.code, 2);
    assert.match(linked.stdout, /drafts\/two\/law\.yaml is read through a symbolic link/);
    assert.ok(!linked.stdout.includes('hidden'), linked.stdout);
  });
});

test('test 1956: what does not go with --law, or with named files, is refused with its own words', async () => {
  await withSample(async (s) => {
    draft(s, 'drafts/law');
    const refusals: [string[], string][] = [
      [['--law', 'drafts/law', '--law-from', 'main'], '--law and --law-from each name the law that judges; give one'],
      [['--law', 'drafts/law', '--review'], '--review does not go with --law, since a pass is recorded for the law in force; lawcheck try <rule> <file> --law <folder> asks the reviewer and records nothing'],
      [['src/core', '--full'], 'a check of named files takes --law and --json alone'],
      [['--law', 'drafts/none'], '--law names drafts/none, which holds no law.yaml; give a folder shaped as .lawcheck is'],
    ];
    for (const [args, message] of refusals) {
      const run = await check(s, ...args);
      assert.equal(run.stdout.split('\n')[2], `error[usage]  ${message}`, args.join(' '));
      assert.equal(run.code, 2);
    }
    const named = await check(s, 'src/core/price.ts', '--law', 'drafts/law');
    assert.match(named.stdout, /^lawcheck: FAIL {2}1 error in 1 named file$/m, named.stdout);
  });
});

test('test 1957: a candidate law and the same law in force give the same findings', async () => {
  await withSample(async (s) => {
    write(s, 'src/core/total.ts', BREAK);
    write(s, 'drafts/law/law.yaml', readFileSync(join(s, '.lawcheck/law.yaml'), 'utf8'));
    write(s, 'drafts/law/rules/no-console.mjs', NO_CONSOLE);
    write(s, 'drafts/law/rules/no-todo.mjs', readFileSync(join(s, '.lawcheck/rules/no-todo.mjs'), 'utf8'));
    const of = async (...args: string[]) => JSON.parse((await check(s, '--full', '--json', ...args)).stdout).findings;
    assert.deepEqual(await of('--law', 'drafts/law'), await of());
  });
});

test('test 1958: every error of a run under --law names the file of the folder, and its next step runs the same command', async () => {
  await withSample(async (s) => {
    const cases: [string, string | null, RegExp, string][] = [
      [`${lawText()}oops: 1\n`, NO_CONSOLE, /^drafts\/law\/law\.yaml:\d+ {2}error\[law-invalid\] /m, 'next: fix drafts/law/law.yaml, then run lawcheck check --law drafts/law'],
      [lawText(), "throw new Error('boom');\n", /^drafts\/law\/rules\/no-console\.mjs {2}error\[rule-crashed\] {2}fails to load: boom$/m, 'next: fix drafts/law/rules/no-console.mjs, then run lawcheck check --law drafts/law'],
      [lawText(), "import '../../package.json';\nexport const check = () => [];\n", /^drafts\/law\/rules\/no-console\.mjs {2}error\[rule-crashed\] /m, 'then run lawcheck check --law drafts/law'],
      [lawText(), null, /^drafts\/law\/law\.yaml:3 {2}error\[rule-missing-file\] .*drafts\/law\/rules\/no-console\.mjs/m, 'then run lawcheck check --law drafts/law'],
    ];
    for (const [law, rule, message, next] of cases) {
      git(s, 'clean', '-qfdx', 'drafts');
      draft(s, 'drafts/law', law, rule);
      const run = await check(s, 'src/core/price.ts', '--law', 'drafts/law');
      assert.match(run.stdout, message);
      assert.ok(run.stdout.trimEnd().endsWith(next), run.stdout);
      assert.equal(run.code, 2);
    }
  });
});

test('test 1959: T7, a rule of a folder reads no file outside the repository, as a rule in force reads none', async () => {
  await withSample(async (s, dir) => {
    write(dir, 'secret.txt', 'kept');
    const reads = `import { readFileSync } from 'node:fs';\nexport const check = () => { readFileSync(${JSON.stringify(join(dir, 'secret.txt'))}); return []; };\n`;
    draft(dir, 'outside', lawText(), reads);
    const run = await check(s, 'src/core/price.ts', '--law', '../outside');
    assert.equal(run.code, 2, run.stdout);
    assert.match(run.stdout, /error\[rule-crashed\] .*secret\.txt outside the root and Lawcheck's folder/);
    assert.ok(!run.stdout.includes('kept'), run.stdout);
  });
});

test('test 1960: the JSON of a check names the ref of --law-from in scope.law, and null without either flag', async () => {
  await withSample(async (s) => {
    const scope = async (...args: string[]) => JSON.parse((await check(s, '--base', 'main', '--json', ...args)).stdout).scope.law;
    assert.equal(await scope(), null);
    assert.equal(await scope('--law-from', 'main'), 'main');
  });
});

// The law of another checkout: its folder is named .lawcheck too, so a path in it holds the path of the law in force.
const THEIRS = '../other/.lawcheck';

async function namesTheirs(cases: [(dir: string) => void, string, string][]): Promise<void> {
  await withSample(async (s, dir) => {
    for (const [change, error, next] of cases) {
      rmSync(join(dir, 'other'), { recursive: true, force: true });
      draft(dir, 'other/.lawcheck');
      change(dir);
      const run = await check(s, 'src/core/price.ts', '--law', THEIRS);
      assert.ok(run.stdout.split('\n')[2]!.startsWith(error), run.stdout);
      assert.ok(run.stdout.trimEnd().endsWith(`next: ${next}, then run lawcheck check --law ${THEIRS}`), run.stdout);
      assert.equal(run.code, 2);
    }
  });
}

test('test 1995: an error about the law of another checkout names each of its files once, by the folder given, and its next step runs the same command', async () => {
  await namesTheirs([
    [(dir) => write(dir, 'other/.lawcheck/rules/notes.txt', 'n\n'), `${THEIRS}/rules/notes.txt  error[rule-file-without-entry]  the file is no rule of the law and lies outside ${THEIRS}/rules/lib/`, `add a rule for ${THEIRS}/rules/notes.txt to the law, or move the file to ${THEIRS}/rules/lib/`],
    [(dir) => draft(dir, 'other/.lawcheck', lawText(), "import '../../../gone.mjs';\nexport const check = () => [];\n"), `${THEIRS}/rules/no-console.mjs  error[rule-crashed]  fails to load: ${THEIRS}/rules/no-console.mjs imports '../../../gone.mjs', which leads outside the rules`, `import what ${THEIRS}/rules/no-console.mjs needs from a file of lib/ beside it`],
  ]);
});

test('test 2000: a limit that the law of another checkout passes names the file by the folder given, and its next step runs the same command', async () => {
  const many = "export const check = ({ files: [file] }) => Array.from({ length: 200_001 }, () => ({ file: file.path, message: 'm' }));\n";
  await namesTheirs([
    [(dir) => draft(dir, 'other/.lawcheck', `${lawText()}${'#'.repeat(1024 * 1024)}\n`), `${THEIRS}/law.yaml:1  error[file-too-large]`, `make ${THEIRS}/law.yaml hold less than its limits (1 MiB, 10,000 rules and 1,000 types)`],
    [(dir) => write(dir, 'other/.lawcheck/rules/lib/data.txt', 'a'.repeat(16 * 1024 * 1024 + 1)), `${THEIRS}/rules/lib/data.txt  error[file-too-large]`, `make ${THEIRS}/rules/lib/data.txt smaller than 16 MiB`],
    [(dir) => draft(dir, 'other/.lawcheck', lawText(), many), `${THEIRS}/rules/no-console.mjs  error[too-many-findings]`, 'make the rules return fewer findings, or ask the user to narrow the types that list them'],
  ]);
});

test('test 1996: a file given in place of the folder and a copy that cannot be written end with an error that says so, and a folder with a $ in its name is named as given', async () => {
  await withSample(async (s) => {
    draft(s, 'drafts/$&');
    const file = await check(s, '--law', 'drafts/$&/law.yaml');
    assert.equal(file.stdout.split('\n')[2], 'error[usage]  --law names drafts/$&/law.yaml, which holds no law.yaml; give a folder shaped as .lawcheck is');
    const rule = await lawcheck(s, ['try', '--rule-file', 'drafts/$&/law.yaml/no-log.mjs', 'src']);
    assert.match(rule.stdout, /^drafts\/\$&\/law\.yaml\/no-log\.mjs {2}error\[file-unreadable\]/m, rule.stdout);
    write(s, 'drafts/$&/law.yaml', `${lawText()}oops: 1\n`);
    const broken = await check(s, '--law', 'drafts/$&');
    assert.ok(broken.stdout.trimEnd().endsWith('next: fix drafts/$&/law.yaml, then run lawcheck check --law drafts/$&'), broken.stdout);
    draft(s, 'drafts/law');
    write(s, '.lawcheck/.local', 'a file\n');
    const unwritten = await check(s, '--law', 'drafts/law');
    assert.ok(unwritten.stdout.trimEnd().endsWith('next: make .lawcheck/.local writable, then run lawcheck check --law drafts/law'), unwritten.stdout);
  });
});

function opens(path: string): boolean {
  try {
    readFileSync(path);
    return true;
  } catch {
    return false;
  }
}

// chmod takes no right to read from root, and none on Windows, and there the run judges as before.
test('test 1997: a folder and a rule file that this user may not open are named as unreadable, and never as a fault of Lawcheck', async () => {
  await withSample(async (s) => {
    draft(s, 'drafts/law');
    write(s, 'drafts/law/rules/lib/word.mjs', '');
    for (const [folder, mode, named] of [['drafts/law', 0o000, 'drafts/law/law.yaml'], ['drafts/law/rules/lib', 0o444, 'drafts/law/rules/lib/word.mjs']] as const) {
      chmodSync(join(s, folder), mode);
      try {
        const expected = opens(join(s, named)) ? 'note: ' : `${named}  error[file-unreadable]  the file cannot be read (EACCES)`;
        const run = await check(s, 'src/core/price.ts', '--law', 'drafts/law');
        assert.ok(run.stdout.split('\n').some((line) => line.startsWith(expected)), run.stdout);
      } finally {
        chmodSync(join(s, folder), 0o755);
      }
    }
  });
});

async function triedRuns(s: string, ...args: string[]): Promise<{ findings: { message: string }[] }[]> {
  return JSON.parse((await lawcheck(s, ['try', ...args, 'src/core/price.ts', '--json'])).stdout).runs;
}

test('test 1998: a script rule of a folder imports the helpers of that folder and not those of the law in force, by a relative path and by a name of package.json, and so does a rule from a file', async () => {
  await withSample(async (s) => {
    write(s, 'package.json', '{"name":"sample","imports":{"#word":"./.lawcheck/rules/lib/word.mjs"}}\n');
    const rule = "import { WORD } from './lib/word.mjs';\nimport { WORD as named } from '#word';\nexport const check = ({ files: [file] }) => [{ file: file.path, message: `${WORD} ${named}` }];\n";
    draft(s, 'drafts/law', lawText(), rule);
    write(s, 'drafts/law/rules/lib/word.mjs', "export const WORD = 'mine';\n");
    write(s, '.lawcheck/rules/lib/word.mjs', "export const WORD = 'of the law in force';\n");
    write(s, 'elsewhere/no-console.mjs', rule);
    for (const args of [['no-console'], ['--rule-file', 'elsewhere/no-console.mjs']]) {
      const [run] = await triedRuns(s, ...args, '--law', 'drafts/law');
      assert.deepEqual(run!.findings.map(({ message }) => message), ['mine mine'], args.join(' '));
    }
  });
});

test('test 2001: the prompt of a reviewer rule of a folder holds the text, the context and the companion of that folder, as it will once that law is in force', async () => {
  await withSample(async (s) => {
    const law = lawText({ rules: '  tone:\n    why: Messages say what to do.\n    context: [.lawcheck/rules/lib/words.txt]\n    companion: .lawcheck/rules/lib/beside.mjs\n' }).replace('[no-console]', '[tone]');
    const put = (folder: string, word: string, beside: string): void => {
      draft(s, folder, law, null);
      write(s, `${folder}/rules/tone.md`, `Be ${word}.\n`);
      write(s, `${folder}/rules/lib/words.txt`, `${word}\n`);
      write(s, `${folder}/rules/lib/beside.mjs`, `export const companion = () => ['${beside}'];\n`);
    };
    rmSync(join(s, '.lawcheck'), { recursive: true });
    put('.lawcheck', 'of the law in force', 'src/core/tax.ts');
    put('drafts/law', 'mine', 'src/cli/main.ts');
    const prompt = await triedRuns(s, 'tone', '--dry-run', '--law', 'drafts/law');
    assert.notDeepEqual(prompt, await triedRuns(s, 'tone', '--dry-run'));
    put('.lawcheck', 'mine', 'src/cli/main.ts');
    assert.deepEqual(prompt, await triedRuns(s, 'tone', '--dry-run'));
  });
});

test('test 2003: a companion of a folder that returns a path git does not list is named by its place in that folder', async () => {
  await withSample(async (s) => {
    draft(s, 'drafts/law', lawText({ rules: '  tone:\n    why: Messages say what to do.\n    companion: .lawcheck/rules/lib/beside.mjs\n' }).replace('[no-console]', '[tone]'), null);
    write(s, 'drafts/law/rules/tone.md', 'Every message says what to do.\n');
    write(s, 'drafts/law/rules/lib/beside.mjs', "export const companion = () => ['gone.ts'];\n");
    const run = await lawcheck(s, ['try', 'tone', 'src/core/price.ts', '--dry-run', '--law', 'drafts/law']);
    assert.match(run.stdout, /^drafts\/law\/rules\/lib\/beside\.mjs {2}error\[rule-crashed\] {2}returns 'gone\.ts'/m, run.stdout);
  });
});

test('test 1999: a change of the law in force is no news under --law, whose note stands alone', async () => {
  await withSample(async (s) => {
    draft(s, 'drafts/law');
    write(s, '.lawcheck/law.yaml', `${readFileSync(join(s, '.lawcheck/law.yaml'), 'utf8')}# changed\n`);
    const notes = async (...args: string[]) => (await check(s, '--base', 'main', ...args)).stdout.split('\n').filter((line) => line.startsWith('note: '));
    assert.deepEqual(await notes('--law', 'drafts/law'), [NOTE]);
    assert.notDeepEqual(await notes(), []);
  });
});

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
      [['--rule-file', 'drafts/no-log.mjs'], 'say what to try it on: paths, or --types <ids>'],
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

test('test 2002: --types is refused for a type with no file and for a reviewer rule, whose words name --law again', async () => {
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

test('test 1968: T7, a run under --law writes no reader cache for the files it reads, so .lawcheck/ holds what it held', async () => {
  await withSample(async (s) => {
    write(s, 'src/main/java/a/A.java', 'package a;\npublic class A {}\n');
    write(s, 'src/main/java/b/B.java', 'package b;\nimport a.A;\npublic class B { A a; }\n');
    write(s, 'drafts/law/law.yaml', 'lawcheck: 0.1.0\ntypes:\n  java:\n    paths: ["src/main/java/**"]\n    may_use: [java]\n');
    const before = held(s);
    const run = await check(s, '--law', 'drafts/law', '--full');
    assert.equal(run.code, 0, run.stdout);
    assert.deepEqual(held(s), before);
  });
});
