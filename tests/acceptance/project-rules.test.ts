import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check, findingLines, git, lawcheck, read, startLawcheck, write } from './helpers.ts';
import { sparse, textHead } from '../limits/support.ts';
import { TEST_RULE_MS } from '../numbers.ts';
import { errorsOf, headOf, lawOf, lines, notesOf, onBranch, put, rulePath, typeOf, word } from './old-findings-shared.ts';
import type { Files } from './old-findings-shared.ts';

const LAW_PATH = '.lawcheck/law.yaml';
const PROJECT = '    scope: project\n';

const KEY_FILES: Files = {
  [LAW_PATH]: `lawcheck: 0.1.0

rules:
  key-files:
    why: The release script reads these files.
    scope: project
types:
  docs:
    paths: ["docs/**"]
`,
  [rulePath('key-files')]: `export async function check({ files }) {
  const paths = new Set(files.map((file) => file.path));
  const findings = ['LICENSE', 'docs/index.md'].filter((path) => !paths.has(path)).map((path) => ({ message: \`\${path} is missing\` }));
  const topics = files.find((file) => file.path === 'docs/topics.json');
  if (topics === undefined) return findings;
  const { text } = await topics.read();
  for (const name of JSON.parse(text)) {
    if (!paths.has(\`docs/\${name}.md\`)) findings.push({ file: topics.path, message: \`names \${name}, and docs/\${name}.md is not there\` });
  }
  return findings;
}
`,
  LICENSE: 'free\n',
  'docs/topics.json': '["index"]\n',
  'docs/index.md': 'index\n',
  'docs/old.md': 'old\n',
};

const OLDER = 'note: key-files judges the whole project, so what breaks it may be older than this change';
const nextOf = (run: { stdout: string }) => run.stdout.trimEnd().split('\n').at(-1) ?? '';
const FEWER = 'next: make the rule whole return fewer findings, or ask the user to change its scope, then run lawcheck check';
const one = (rule: string, more: Files = {}, status = ''): Files => ({ [LAW_PATH]: lawOf({ whole: PROJECT + status }, typeOf('code', 'src/**', [])), [rulePath('whole')]: rule, ...more });

test('test 2170: a rule about the whole project finds a missing file and two lists that disagree, and passes once the project keeps it', async () => {
  await onBranch(KEY_FILES, async (repo) => {
    rmSync(join(repo, 'docs/index.md'));
    put(repo, { 'docs/topics.json': '["upgrade"]\n', 'docs/old.md': 'new\n' });
    const run = await check(repo);
    assert.equal(run.stdout, lines(
      'lawcheck: FAIL  2 changed files (against main), 2 errors about the whole project',
      OLDER,
      '',
      '.lawcheck/law.yaml:4  error[key-files]  docs/index.md is missing',
      '  why:  The release script reads these files.',
      'docs/topics.json  error[key-files]  names upgrade, and docs/upgrade.md is not there',
      '',
      'next: make the project keep the rule key-files: docs/index.md is missing',
    ));
    assert.equal(run.code, 1);
    const document = JSON.parse((await check(repo, '--base', 'main', '--json')).stdout);
    assert.deepEqual(document.summary, { errors: 2, warnings: 0, debt: 0, not_read: 0, waivers: 0, unresolved: 0 });
    assert.deepEqual(document.findings.map((f: { file: string; line?: number; type: string; debt: boolean; scope: string }) => [f.file, f.line, f.type, f.debt, f.scope]), [[LAW_PATH, 4, '', false, 'project'], ['docs/topics.json', undefined, 'docs', false, 'project']]);
    put(repo, { 'docs/index.md': 'index\n', 'docs/upgrade.md': 'upgrade\n' });
    assert.deepEqual([(await check(repo)).stdout, (await check(repo)).code], ['lawcheck: PASS  3 changed files (against main)\n', 0]);
  });
});

test('test 2171: what the base broke blocks a change that is not to blame, and one with no file in it, and a note says that it may be older', async () => {
  const { LICENSE: _gone, ...broken } = KEY_FILES;
  await onBranch(broken, async (repo) => {
    const found = ['.lawcheck/law.yaml:4  error[key-files]  LICENSE is missing'];
    const none = await check(repo);
    assert.deepEqual([headOf(none), notesOf(none), errorsOf(none), none.code], ['lawcheck: FAIL  nothing changed against main, 1 error about the whole project', [OLDER], found, 1]);
    write(repo, 'docs/old.md', 'new\n');
    for (const args of [[], ['--full'], ['--strict']]) {
      const run = await check(repo, '--base', 'main', ...args);
      assert.deepEqual([headOf(run), notesOf(run), errorsOf(run), run.code], ['lawcheck: FAIL  1 changed file (against main), 1 error about the whole project', [OLDER], found, 1], args.join(' '));
    }
    assert.ok((await check(repo, '--full', '--base', 'main')).stdout.includes('debt (not from this change): none'));
  });
  // The change touches the file that broke the rule before it, and nothing of what broke it.
  await onBranch({ ...KEY_FILES, 'docs/topics.json': '["gone"]\n' }, async (repo) => {
    write(repo, 'docs/topics.json', '[\n  "gone"\n]\n');
    const run = await check(repo);
    assert.deepEqual([notesOf(run), errorsOf(run)], [[OLDER], ['docs/topics.json  error[key-files]  names gone, and docs/gone.md is not there']]);
  });
});

test('test 2172: an advisory rule about the whole project warns and passes', async () => {
  await onBranch(one("export const check = () => [{ message: 'is odd' }];\n", { 'src/a.ts': 'a\n' }, '    status: advisory\n'), async (repo) => {
    const run = await check(repo);
    assert.deepEqual([headOf(run), findingLines(run.stdout), notesOf(run), run.code], ['lawcheck: PASS  nothing changed against main, 1 warning about the whole project', ['.lawcheck/law.yaml:3  warning[whole]  is odd'], [], 0]);
  });
});

test('test 2173: a check of named files runs no rule about the whole project and says so, and calls no waiver of one unused', async () => {
  const marker = ['lawcheck', 'waive'].join('-');
  await onBranch(one("export const check = () => [{ message: 'is odd' }];\n", { 'src/a.ts': `a // ${marker} whole -- kept\n` }), async (repo) => {
    const run = await check(repo, 'src/a.ts');
    assert.deepEqual([run.stdout, run.code], ['lawcheck: PASS  1 named file, 1 waiver\nnote: 1 rule about the whole project did not run; lawcheck check runs it\n', 0]);
  });
});

const refused: [string, string, Files, string][] = [
  ['a scope of another name', lawOf({ whole: '    scope: repo\n' }, typeOf('code', 'src/**', [])), { [rulePath('whole')]: word('foo') }, ".lawcheck/law.yaml:5  error[law-invalid]  'scope' of rule 'whole' is 'repo'; it takes 'files' or 'project'"],
  ['a type that lists such a rule', lawOf({ whole: PROJECT }, typeOf('code', 'src/**', ['whole'])), { [rulePath('whole')]: word('foo') }, ".lawcheck/law.yaml:9  error[law-invalid]  type 'code' lists the rule 'whole', which is about the whole project and needs no type"],
  ['a reviewer rule with that scope', lawOf({ whole: PROJECT }, typeOf('code', 'src/**', [])), { '.lawcheck/rules/whole.md': 'Say what is unclear.\n' }, ".lawcheck/law.yaml:5  error[law-invalid]  the reviewer rule 'whole' takes no 'scope: project'; only a script rule does"],
];

for (const [what, law, files, expected] of refused) {
  test(`test 2174: ${what} is law-invalid at its line`, async () => {
    await onBranch({ [LAW_PATH]: law, ...files, 'src/a.ts': 'a\n' }, async (repo) => {
      const run = await check(repo);
      assert.deepEqual([errorsOf(run), run.code], [[expected], 2]);
    });
  });
}

test('test 2174: scope: files is what a rule without the key has', async () => {
  await onBranch({ [LAW_PATH]: lawOf({ 'no-foo': '    scope: files\n' }, typeOf('code', 'src/**', ['no-foo'])), [rulePath('no-foo')]: word('foo'), 'src/a.ts': 'a\n' }, async (repo) => {
    write(repo, 'src/a.ts', 'foo\n');
    assert.deepEqual(errorsOf(await check(repo)), ['src/a.ts:1  error[no-foo]  holds foo']);
  });
});

const EACH_FOO = `export async function check({ files }) {
  const findings = [];
  for (const { path, type, read } of files) {
    if (type === null) continue;
    const { lines } = await read();
    lines.forEach((text, at) => { if (text.includes('foo')) findings.push({ file: path, line: at + 1, message: 'holds foo' }); });
  }
  return findings;
}
`;

test('test 2175: a waiver covers a finding of such a rule in a file of the change and outside it, and one that covers nothing is unused', async () => {
  const waived = `foo // ${['lawcheck', 'waive'].join('-')} whole -- kept\n`;
  await onBranch(one(EACH_FOO, { 'src/a.ts': waived, 'src/b.ts': 'b\n' }), async (repo) => {
    assert.equal((await check(repo)).stdout, 'lawcheck: PASS  nothing changed against main\n');
    write(repo, 'src/b.ts', waived);
    const both = JSON.parse((await check(repo, '--base', 'main', '--json')).stdout);
    assert.deepEqual([both.findings, both.waivers.map((w: { file: string; waived: number }) => [w.file, w.waived])], [[], [['src/b.ts', 1]]]);
    put(repo, { 'src/b.ts': waived.replace('foo ', 'bar '), 'src/a.ts': `foo\n${waived}` });
    const run = await check(repo);
    assert.deepEqual(findingLines(run.stdout), ['src/a.ts:1  error[whole]  holds foo', "src/b.ts:1  warning[waiver-unused]  the waiver of 'whole' drops no finding"]);
    assert.equal(headOf(run), 'lawcheck: FAIL  1 warning in 2 changed files (against main), 1 error about the whole project, 2 waivers');
  });
});

test('test 2213: a waiver of such a rule that covers nothing any more is no old finding, though it covered nothing at the base either', async () => {
  const unused = `bar // ${['lawcheck', 'waive'].join('-')} whole -- kept\n`;
  await onBranch(one(EACH_FOO, { 'src/a.ts': unused }), async (repo) => {
    write(repo, 'src/a.ts', `more\n${unused}`);
    const { findings, summary } = JSON.parse((await check(repo, '--base', 'main', '--json')).stdout);
    assert.deepEqual([findings.map((f: { code: string; line: number; debt: boolean }) => [f.code, f.line, f.debt]), summary.warnings, summary.debt], [[['waiver-unused', 2, false]], 1, 0]);
  });
});

test('test 2214: what such a rule finds counts in the number of findings a run may hold', async () => {
  const law = lawOf({ whole: PROJECT }, typeOf('code', 'src/**', [])).replace('types:', 'required: ["loose/**"]\ntypes:');
  await onBranch({ [LAW_PATH]: law, [rulePath('whole')]: "export const check = () => Array.from({ length: 200_000 }, () => ({ message: 'x' }));\n", 'src/a.ts': 'a\n' }, async (repo) => {
    put(repo, { 'loose/b.ts': 'b\n', 'src/a.ts': 'b\n' });
    const run = await check(repo);
    assert.deepEqual([errorsOf(run).map((line) => line.split('  ').slice(0, 2)), nextOf(run), run.code], [[['loose/b.ts', 'error[too-many-findings]']], FEWER, 2]);
  });
});

const NARROW = 'next: make the rules return fewer findings, or ask the user to narrow the types that list them, then run lawcheck check';

for (const [who, whole, each, next] of [['the rule about the whole project', 150_000, 60_000, FEWER], ['the rule about files', 60_000, 150_000, NARROW]] as const) {
  test(`test 2220: too many findings, most of them of ${who}, end with the step that lowers them`, async () => {
    const many = (length: number) => `export const check = () => Array.from({ length: ${length} }, () => ({ message: 'x' }));\n`;
    const law = lawOf({ whole: PROJECT, each: '' }, typeOf('code', 'src/**', ['each']));
    await onBranch({ [LAW_PATH]: law, [rulePath('whole')]: many(whole), [rulePath('each')]: many(each), 'src/a.ts': 'a\n' }, async (repo) => {
      write(repo, 'src/a.ts', 'b\n');
      const run = await check(repo);
      assert.deepEqual([errorsOf(run).map((line) => line.split('  ')[0]), nextOf(run)], [[rulePath('each'), rulePath('whole')], next]);
    });
  });
}

test('test 2221: a file too large that such a rule reads, or names a line of, is one for the rule to leave alone, since no type may take it', async () => {
  const law = lawOf({ whole: PROJECT }, typeOf('code', 'src/**', [])).replace('types:', 'ignored: ["gen/**"]\ntypes:');
  const reads = "export async function check({ files }) {\n  await files.find(({ path }) => path === 'gen/big.txt').read();\n  return [];\n}\n";
  const names = "export const check = () => [{ file: 'gen/big.txt', line: 1, message: 'x' }];\n";
  await onBranch({ [LAW_PATH]: law, [rulePath('whole')]: reads, 'src/a.ts': 'a\n' }, async (repo) => {
    sparse(repo, 'gen/big.txt', textHead('x'), 536_870_889);
    for (const rule of [reads, names]) {
      write(repo, rulePath('whole'), rule);
      const run = await check(repo);
      assert.deepEqual([errorsOf(run).map((line) => line.split('  ').slice(0, 2)), nextOf(run), run.code], [[['gen/big.txt', 'error[file-too-large]']], 'next: make the rule whole leave gen/big.txt alone, or make gen/big.txt hold at most 536,870,888 bytes, then run lawcheck check', 2]);
    }
    assert.match(nextOf(await lawcheck(repo, ['try', 'whole'])), /^next: make the rule whole leave gen\/big\.txt alone, .*, then run lawcheck try again$/);
  });
});

test('test 2222: a finding of such a rule in a file whose old text cannot be compared gets no note about it, since it is never compared', async () => {
  const law = lawOf({ whole: PROJECT, 'no-foo': '' }, typeOf('code', 'src/**', ['no-foo']));
  await onBranch({ [LAW_PATH]: law, [rulePath('whole')]: EACH_FOO, [rulePath('no-foo')]: word('bar'), '.gitattributes': 'src/a.ts ident\n', 'src/a.ts': 'foo\n' }, async (repo) => {
    write(repo, 'src/a.ts', 'foo\nmore\n');
    assert.deepEqual(notesOf(await check(repo)), [OLDER.replace('key-files', 'whole')]);
    write(repo, 'src/a.ts', 'foo\nbar\n');
    assert.equal(notesOf(await check(repo)).length, 2);
  });
});

const bad: [string, string, string][] = [
  ['a file git does not list', "[{ file: 'src/none.ts', message: 'x' }]", "returns a finding about 'src/none.ts', which is no file git lists here for the whole project"],
  ['a file that is no path', "[{ file: 7, message: 'x' }]", 'returns a finding whose file is the number 7, not a path, for the whole project'],
  ['a line and no file', "[{ line: 1, message: 'x' }]", 'returns a finding with a line and no file for the whole project'],
  ['a line past the end', "[{ file: 'src/a.ts', line: 9, message: 'x' }]", 'returns a finding at line 9, outside lines 1 to 1 for src/a.ts'],
  ['no list', '7', 'returns no list for the whole project'],
  ['a throw', "(() => { throw new Error('boom'); })()", 'throws on the whole project: boom'],
];

for (const [what, value, message] of bad) {
  test(`test 2177: ${what} makes such a rule rule-crashed`, async () => {
    await onBranch(one(`export const check = () => ${value};\n`, { 'src/a.ts': 'a\n' }), async (repo) => {
      const run = await check(repo);
      assert.deepEqual([errorsOf(run), run.code], [[`${rulePath('whole')}  error[rule-crashed]  ${message}`], 2]);
    });
  });
}

test('test 2211: such a rule that hangs is stopped at the limit of its one call, not at the limit of a call for one file', async () => {
  await onBranch(one('export function check() { while (true) {} }\n', { 'src/a.ts': 'a\n' }), async (repo) => {
    const run = await startLawcheck(repo, ['check', '--base', 'main'], { limits: { projectMs: TEST_RULE_MS } }).ended;
    assert.deepEqual([errorsOf(run), run.code], [[`${rulePath('whole')}  error[rule-crashed]  passes ${TEST_RULE_MS / 1000} seconds on the whole project`], 2]);
  });
});

test('test 2212: such a rule that asks for every text at once and hangs on the first is stopped at its limit and named alone', async () => {
  const hangs = 'export async function check({ files }) {\n  await Promise.all(files.map(async (file) => { await file.read(); while (true) {} }));\n}\n';
  const law = lawOf({ whole: PROJECT, other: PROJECT }, typeOf('code', 'src/**', []));
  const big = 'some words\n'.repeat(400_000);
  await onBranch({ [LAW_PATH]: law, [rulePath('whole')]: hangs, [rulePath('other')]: EACH_FOO, 'src/a.ts': 'a\n', 'src/b.ts': big, 'src/c.ts': big }, async (repo) => {
    const run = await startLawcheck(repo, ['check', '--base', 'main'], { limits: { projectMs: TEST_RULE_MS } }).ended;
    assert.deepEqual([errorsOf(run), run.code], [[`${rulePath('whole')}  error[rule-crashed]  passes ${TEST_RULE_MS / 1000} seconds on the whole project`], 2]);
  });
});

test('test 2182: a rule about the whole project that crashes and one about files are both named, and the next step of a run names an error of the change before one about the project', async () => {
  const law = lawOf({ whole: PROJECT, 'no-foo': '' }, typeOf('code', 'src/**', ['no-foo']));
  await onBranch({ [LAW_PATH]: law, [rulePath('whole')]: 'export const check = () => 7;\n', [rulePath('no-foo')]: 'export const check = () => 8;\n', 'src/a.ts': 'a\n' }, async (repo) => {
    write(repo, 'src/a.ts', 'foo\n');
    assert.deepEqual(errorsOf(await check(repo)).map((line) => line.split('  ')[0]), [rulePath('no-foo'), rulePath('whole')]);
    put(repo, { [rulePath('whole')]: "export const check = () => [{ message: 'is odd' }];\n", [rulePath('no-foo')]: word('foo') });
    const run = await check(repo);
    assert.match(headOf(run), /^lawcheck: FAIL {2}1 error in 3 changed files \(against main\), 1 error about the whole project$/);
    assert.equal(run.stdout.trimEnd().split('\n').at(-1), 'next: fix src/a.ts:1');
  });
});

test('test 2180: under --law and --law-from the rule of the law they name runs, and its line is named as that law is', async () => {
  await onBranch(one("export const check = () => [{ message: 'is in force' }];\n", { 'src/a.ts': 'a\n' }), async (repo) => {
    write(repo, 'drafts/law.yaml', read(repo, LAW_PATH).replaceAll('whole', 'draft'));
    write(repo, 'drafts/rules/draft.mjs', "export const check = ({ files }) => [{ message: `sees ${files.length}` }];\n");
    const draft = await check(repo, '--law', 'drafts', '--base', 'main');
    assert.deepEqual(errorsOf(draft), ['drafts/law.yaml:3  error[draft]  sees 6']);
    assert.ok(draft.stdout.endsWith('next: make the project keep the rule draft: sees 6\n'), draft.stdout);
    write(repo, rulePath('whole'), 'export const check = () => [];\n');
    assert.equal(errorsOf(await check(repo)).length, 0);
    assert.deepEqual(errorsOf(await check(repo, '--law-from', 'main', '--base', 'main')), ['.lawcheck/law.yaml:3  error[whole]  is in force']);
  });
});

test('test 2184: the SARIF file holds what such a rule finds, at the rule in the law or in a file outside the change', async () => {
  await onBranch(one("export const check = () => [{ message: 'is odd' }, { file: 'src/a.ts', line: 1, message: 'is odd here' }];\n", { 'src/a.ts': 'a\n' }), async (repo) => {
    const run = await lawcheck(repo, ['check', '--base', 'main', '--sarif', 'out.sarif'], {}, { expect: { writes: ['out.sarif'] } });
    assert.equal(run.code, 1, run.stdout);
    const { results } = JSON.parse(read(repo, 'out.sarif')).runs[0];
    const placed = results.map((r: { level: string; properties: { scope: string }; locations: { physicalLocation: { artifactLocation: { uri: string }; region: { startLine: number } } }[] }) => {
      const { artifactLocation, region } = r.locations[0]!.physicalLocation;
      return [r.level, r.properties.scope, artifactLocation.uri, region.startLine];
    });
    assert.deepEqual(placed, [['error', 'project', LAW_PATH, 3], ['error', 'project', 'src/a.ts', 1]]);
  });
});

test('test 2215: a key that such a rule quotes shows as [key], in the finding and in the next step', async () => {
  const key = 'sk-ant-of-this-test-0123456789';
  await onBranch(one("export const check = async ({ files }) => [{ message: `holds ${(await files.find(({ path }) => path === 'src/a.ts').read()).lines[0]}` }];\n", { 'src/a.ts': `${key}\n` }), async (repo) => {
    for (const more of [[], ['--json']]) {
      const { stdout } = await lawcheck(repo, ['check', '--base', 'main', ...more], { LAWCHECK_REVIEWER_KEY: key });
      assert.deepEqual([stdout.includes(key), stdout.split('holds [key]').length - 1], [false, 2], stdout);
    }
  });
});

test('test 2185: the note on a changed law names a scope that changed, and explain says what the rule is about', async () => {
  const law = lawOf({ whole: PROJECT }, typeOf('code', 'src/**', []));
  await onBranch({ ...one('export const check = () => [];\n', { 'src/a.ts': 'a\n' }), [LAW_PATH]: law }, async (repo) => {
    const text = (await lawcheck(repo, ['explain', '--rule', 'whole'])).stdout;
    assert.ok(text.endsWith('  scope:  the whole project, in one call for each check; no type lists it\n'), text);
    assert.equal(JSON.parse((await lawcheck(repo, ['explain', '--rule', 'whole', '--json'])).stdout).scope, 'project');
    write(repo, LAW_PATH, law.replace(PROJECT, ''));
    assert.ok(notesOf(await check(repo)).some((note) => note.endsWith(': makes the rule whole judge the files of its types')));
    git(repo, 'commit', '-q', '-a', '-m', 'files');
    write(repo, LAW_PATH, law);
    assert.ok(notesOf(await check(repo, '--base', 'work')).some((note) => note.endsWith(': makes the rule whole judge the whole project')));
  });
});

test('test 2183: try runs such a rule of the law with no paths, and one from a file with --project, and names no file where the rule names none', async () => {
  await onBranch(KEY_FILES, async (repo) => {
    rmSync(join(repo, 'LICENSE'));
    write(repo, 'docs/topics.json', '["gone"]\n');
    write(repo, 'drafts/other.mjs', read(repo, rulePath('key-files')));
    const finds = (id: string, why: string[]) => ['', `the whole project  error[${id}]  LICENSE is missing`, ...why, `docs/topics.json  error[${id}]  names gone, and docs/gone.md is not there`];
    const inLaw = await lawcheck(repo, ['try', 'key-files']);
    assert.deepEqual([inLaw.stdout, inLaw.code], [lines('lawcheck: try key-files (script rule, enforced)  2 findings about the whole project (7 files)', ...finds('key-files', ['  why:  The release script reads these files.'])), 1]);
    const draft = await lawcheck(repo, ['try', '--rule-file', 'drafts/other.mjs', '--project']);
    assert.deepEqual([draft.stdout, draft.code], [lines('lawcheck: try other (script rule in drafts/other.mjs, not in the law)  2 findings about the whole project (7 files)', ...finds('other', [])), 1]);
    const { files, summary, runs } = JSON.parse((await lawcheck(repo, ['try', 'key-files', '--json'])).stdout);
    assert.deepEqual([files, summary, runs.map((r: { file: string | null; findings: { scope: string }[] }) => [r.file, ...r.findings.map((f) => f.scope)])], [7, { findings: 2, files_with_findings: 1, waived: 0, calls_made: 0 }, [[null, 'project'], ['docs/topics.json', 'project']]]);
    put(repo, { LICENSE: 'free\n', 'docs/topics.json': '[]\n' });
    const kept = await lawcheck(repo, ['try', 'key-files']);
    assert.deepEqual([kept.stdout, kept.code], ['lawcheck: try key-files (script rule, enforced)  nothing found in the whole project (8 files)\n', 0]);
  });
});

const usage: [string[], string][] = [
  [['key-files', 'docs/old.md'], 'key-files is about the whole project and gets every file, so it takes no paths and no --types: lawcheck try key-files'],
  [['key-files', '--types', 'docs'], 'key-files is about the whole project and gets every file, so it takes no paths and no --types: lawcheck try key-files'],
  [['--rule-file', '.lawcheck/rules/key-files.mjs', 'docs/old.md'], 'key-files is about the whole project and gets every file, so it takes no paths and no --types: lawcheck try --rule-file <file> --project'],
  [['key-files', '--project'], '--project goes only with --rule-file; a rule of the law says in its scope what it is about'],
  [['--rule-file', 'other.mjs'], 'say what to try it on: paths, --types <ids>, or --project for a rule about the whole project'],
  [['--rule-file', 'other.mjs', '--project', 'docs/old.md'], 'a rule about the whole project gets every file, so --project goes with no paths and no --types'],
];

test('test 2183: try refuses a file to a rule that gets every file, and --project to a rule of the law', async () => {
  await onBranch(KEY_FILES, async (repo) => {
    for (const [args, message] of usage) {
      const run = await lawcheck(repo, ['try', ...args]);
      assert.deepEqual([run.stdout.split('\n')[2], run.code], [`error[usage]  ${message}`, 2], args.join(' '));
    }
  });
});
