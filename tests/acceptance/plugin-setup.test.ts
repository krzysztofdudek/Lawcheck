import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { inTemp, lawcheck, newRepository, ROOT, write } from './helpers.ts';
import { blocksOf } from '../contract/docs-blocks.ts';
import { SKILL, SKILL_TEXT } from './plugin-shared.ts';

function skillFiles(dir = SKILL): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? skillFiles(join(dir, entry.name)) : entry.name.endsWith('.md') ? [join(dir, entry.name)] : []));
}

function namedParts(text: string): { parts: string[]; steps: number[]; links: string[] } {
  const parts = [...text.matchAll(/\bparts? ((?:"[^"\n]+"(?:, | and | or )?)+)/g)].flatMap((match) => [...match[1]!.matchAll(/"([^"\n]+)"/g)].map((quoted) => quoted[1]!));
  const steps = [...text.matchAll(/\bsteps? (\d+(?:(?:, | and | or )\d+)*)\b/g)].flatMap((match) => [...match[1]!.matchAll(/\d+/g)].map((number) => Number(number[0])));
  const links = [...text.matchAll(/\]\(([^)#:]+\.md)\)/g)].map((match) => match[1]!);
  return { parts, steps, links };
}

function skillProblems(name: string, text: string, headings: string[], exists: (link: string) => boolean): string[] {
  const { parts, steps, links } = namedParts(text);
  const problems: string[] = [];
  for (const part of parts) if (!headings.includes(part)) problems.push(`${name} names the part "${part}", and docs/agent-setup.md has no such heading`);
  for (const step of steps) if (!headings.some((heading) => heading.startsWith(`${step}. `))) problems.push(`${name} names step ${step}, and docs/agent-setup.md has no such step`);
  for (const link of links) if (!exists(link)) problems.push(`${name} links ${link}, which does not exist`);
  return problems;
}

const headingsOf = (page: string): string[] => page.split('\n').filter((line) => line.startsWith('## ')).map((line) => line.slice(3));

test('test 905: every part and step of the setup page that a file of the setup skill names is in docs/agent-setup.md, and every file it links exists', () => {
  const headings = headingsOf(readFileSync(join(ROOT, 'docs', 'agent-setup.md'), 'utf8'));
  const files = skillFiles();
  assert.ok(files.some((file) => file.endsWith(`${sep}SKILL.md`)));
  assert.match(readFileSync(join(SKILL, 'SKILL.md'), 'utf8'), /^---\nname: setup\ndescription: .+\n---\n/);
  let named = 0;
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    named += namedParts(text).parts.length;
    assert.deepEqual(skillProblems(relative(ROOT, file), text, headings, (link) => existsSync(join(dirname(file), link))), []);
  }
  assert.ok(named >= 3, 'the skill names the parts of the page it uses');
});

test('test 905: control, the names of parts and steps are found in every form the skill writes them, and a missing heading, step or link is named', () => {
  const found = namedParts('the page\'s part "Never" holds. Through the page\'s parts "A" and "B", and parts "C", "D" or "E". After step 11 of the page; steps 2 and 7. See [x](references/more.md) and [y](https://example.com/z.md).');
  assert.deepEqual(found, { parts: ['Never', 'A', 'B', 'C', 'D', 'E'], steps: [11, 2, 7], links: ['references/more.md'] });
  const headings = headingsOf('# Page\n\n## 1. Before anything\n\n## Never\n');
  assert.deepEqual(skillProblems('a.md', 'The part "Never" after step 1, see [x](here.md).', headings, () => true), []);
  assert.deepEqual(skillProblems('a.md', 'The part "Gone" after step 9, see [x](missing.md).', headings, () => false), [
    'a.md names the part "Gone", and docs/agent-setup.md has no such heading',
    'a.md names step 9, and docs/agent-setup.md has no such step',
    'a.md links missing.md, which does not exist',
  ]);
});

function sectionOf(page: string, heading: string): string {
  const lines = page.split('\n');
  const start = lines.findIndex((line) => line === `## ${heading}`);
  assert.ok(start >= 0, `docs/agent-setup.md has no part "${heading}"`);
  const end = lines.findIndex((line, i) => i > start && line.startsWith('## '));
  return lines.slice(start, end < 0 ? undefined : end).join('\n');
}

const SENTENCES: [string, string, string][] = [
  ['220', '4. Describe the files as types', 'Generated or vendored code that typed code uses gets a type of its own, with no `may_use` list, and never a place under `ignored`'],
  ['221', '8. Write the rules', 'A written rule counts whether or not the code keeps it today, and its findings go to the question of step 10.'],
  ['222', 'Never', 'Bind a rule to fewer types than the written rule names, to avoid a finding.'],
  ['222', 'Never', 'The exception subtype that the user chose in step 10 is not "out of its type"'],
  ['225', '1. Before anything', 'not in PowerShell: PowerShell has no `mktemp`, and its `cp` is another command.'],
  ['225', '10. Explain, and ask', 'A boundary question offers the three ways of [A boundary the code already breaks](#a-boundary-the-code-already-breaks), never only yes or no.'],
  ['225', '6. Write the lists that hold today', 'A parent type with no list restricts no file that only the parent takes: a new file in its folder, outside the folders of its subtypes, passes unchecked'],
];

const missingSentences = (page: string, wanted: [string, string, string][]): string[] => wanted.filter(([, heading, sentence]) => !sectionOf(page, heading).includes(sentence)).map(([issue, heading, sentence]) => `issue ${issue}: the part "${heading}" lacks "${sentence}"`);

test('test 906: the setup page says that generated code typed code uses gets a type, that a written rule counts whether or not the code keeps it, that a rule is never bound to fewer types than it names, that PowerShell has no mktemp, that step 10 offers three ways, and that a parent type with no list passes a new file unchecked', () => {
  const page = readFileSync(join(ROOT, 'docs', 'agent-setup.md'), 'utf8');
  assert.deepEqual(missingSentences(page, SENTENCES), []);
  assert.ok(!/\bcmp\b[^.]*\bdiffer/.test(page), 'the shell sentence no longer says that cp and cmp differ in PowerShell');
  assert.ok(!/ignored. is only for generated or vendored code, and/.test(page), 'ignored is not offered for code that typed code uses');
});

test('test 1019: the setup page at step 8 tells the agent to run lawcheck explain <path> --tree on a real file before it writes a rule that reads the syntax tree, and to write the rule from the node types and fields it prints', () => {
  const setup = sectionOf(readFileSync(join(ROOT, 'docs', 'agent-setup.md'), 'utf8'), '8. Write the rules');
  assert.ok(setup.includes('Before you write a rule that reads the syntax tree, run `lawcheck explain <path> --tree` on a real file of that language, and write the rule from the node types and fields it prints, since they differ between languages.'));
});

test('test 1020: step 13 of the script-rule guide tells the agent to run lawcheck explain <path> --tree on a real file before it writes a rule that reads the syntax tree, and to write the rule from the node types and fields it prints', () => {
  const guide = sectionOf(readFileSync(join(ROOT, 'docs', 'write-a-script-rule.md'), 'utf8'), '13. Read the syntax tree');
  assert.ok(guide.includes('Before you write a rule that reads the syntax tree, run `lawcheck explain <path> --tree` on a real file of the rule\'s language, and write the rule from the node types and fields it prints, since they differ between languages.'));
});

test('test 906: control, a part that lacks a sentence is named, and a sentence in another part does not count', () => {
  const page = '# P\n\n## 8. Rules\n\nA written rule counts.\n\n## Never\n\nA written rule counts whether or not the code keeps it.\n';
  assert.deepEqual(missingSentences(page, [['221', '8. Rules', 'whether or not the code keeps it']]), ['issue 221: the part "8. Rules" lacks "whether or not the code keeps it"']);
  assert.deepEqual(missingSentences(page, [['221', 'Never', 'whether or not the code keeps it']]), []);
});

const SINCE_FOLDERS: [string, string, string][] = [
  ['2310', '1. Before anything', 'This is advice: each further message makes the user wait and answer again, and a user who wants to go through the law rule by rule gets as many as that takes.'],
  ['2310', '4. Describe the files as types', 'This is advice too: no list and no rule judges a file without a type.'],
  ['2310', '4. Describe the files as types', '- Write the type `law-code` at once, as in the example of step 5, also when the law has no rule yet.'],
  ['2310', '8. Write the rules', 'Before that, look whether the law holds the written rule already.'],
  ['2310', 'Measure a law that is not in force', 'The law in force stays as it is, so never copy a candidate over `.lawcheck/law.yaml`.'],
  ['2310', 'A boundary the code already breaks', 'This way fits a written rule, however many files break it: it stops new uses from the first day and fails no old one.'],
  ['2310', 'Prove each restriction bites', 'For a rule with `status: advisory` the finding is a warning and the check exits 0, and the finding is the proof.'],
];

test('test 2310: the setup page gives its limits as advice, writes the type of the rule files at once, looks at the lists before it writes a script, says once how an advisory rule is proved, and copies nothing over the law in force', () => {
  const page = readFileSync(join(ROOT, 'docs', 'agent-setup.md'), 'utf8');
  assert.deepEqual(missingSentences(page, SINCE_FOLDERS), []);
  assert.equal(page.split('status: advisory` the finding').length, 2, 'one place says how an advisory rule is proved');
  for (const text of [page, SKILL_TEXT('SKILL.md')]) assert.doesNotMatch(text, /\bcp\b[^`]*\.lawcheck\/(law\.yaml|rules)/, 'no command copies over the law in force');
});

test('test 2311: the setup skill writes the first law and nothing else: it holds one file for the agent, sends a redesign to Drawing Board in one sentence, and offers nothing at the end', () => {
  // A folder comes in the order of its file system, so the names are sorted first.
  assert.deepEqual(skillFiles().map((file) => relative(SKILL, file).split(sep).join('/')).sort(), ['SKILL.md']);
  const skill = SKILL_TEXT('SKILL.md');
  for (const sentence of [
    'Ask no question about which row.',
    'say that the law stands and that `lawcheck prime` says how to change it, and stop',
    'say in one sentence that this skill writes down the code as it is, and that the skill Drawing Board (https://github.com/krzysztofdudek/DrawingBoard) takes a redesign through architecture into the law',
    'The final message offers nothing more: no advice and no other run of the skill.',
    'Never skip them because the session looks non-interactive: skip them only when the user said that no one will answer.',
  ]) assert.ok(skill.includes(sentence), `SKILL.md lacks "${sentence}"`);
  assert.equal(skill.split('Drawing Board').length, 2, 'one sentence names Drawing Board');
  for (const page of ['agent-setup', 'plugin', 'claude-code', 'codex-cli', 'copilot-cli', 'files']) assert.doesNotMatch(readFileSync(join(ROOT, 'docs', `${page}.md`), 'utf8'), /advice\.md|target\.md|asks? for advice/, `docs/${page}.md speaks of a mode the skill does not have`);
});

const AFTER_TRIALS: [string, string, string][] = [
  ['2430', '1. Before anything', 'Give this way only when the project has a `package.json`.'],
  ['2430', '2. Read what is written down', 'Read each of these files to its last line, never only its start or the lines a search finds'],
  ['2430', '3. Choose the root', 'Ask the user before `lawcheck init` when they lie in more than one folder. Otherwise put the law at the top and ask nothing, also when all the code sits below one folder, such as `src/`.'],
  ['2430', '4. Describe the files as types', 'In a repository of several packages, projects or apps, each is a unit. In a repository of one, and in a package that holds most of the code, each folder directly below the source folder is a unit'],
  ['2430', '4. Describe the files as types', 'It is one unit only when it has no folders.'],
  ['2430', '4. Describe the files as types', 'Split a unit further only where a written rule of step 2 names folders inside it'],
  ['2430', '4. Describe the files as types', 'never split it into its models, its database scripts and its data'],
  ['2430', '4. Describe the files as types', 'Write `paths` by folder, such as `tools/**`, never by the ending of one language, such as `tools/**/*.rb`.'],
  ['2430', '7. Find the written rules the code breaks', 'Never tell the user that the law cannot hold a written rule before you did this.'],
  ['2430', '7. Find the written rules the code breaks', "A use that the rule's own exception allows breaks nothing: ask only about the other uses."],
  ['2430', '8. Write the rules', 'A rule that a linter stops gets no script either, unless the user asks for it.'],
  ['2430', '8. Write the rules', "gives an error and no warning, and the project's own checks run the linter"],
  ['2430', '8. Write the rules', 'A mention in a settings file is not enough.'],
  ['2430', '10. Explain, and ask', 'take the option you recommended, and list it under **I decided**, never under **You decided**.'],
  ['2430', '10. Explain, and ask', "keep to the user's words, and say under **You decided** what that changes for the one."],
  ['2430', '11. Finish', 'copied from the `law` line of `lawcheck doctor`'],
  ['2430', '11. Finish', 'each name and each count of the last lines `untyped:`'],
  ['2430', '11. Finish', 'each written rule left to a linter, with the file that enforces it and the words that Lawcheck can hold it too when the user says so.'],
];

test('test 2430: the setup page reads each file to its end, asks about the root only when manifests lie in several folders, says where a unit starts and that only a written rule splits it, writes paths by folder, leaves to a linter only a rule that the linter stops, and says what an answer decides', () => {
  const page = readFileSync(join(ROOT, 'docs', 'agent-setup.md'), 'utf8');
  assert.deepEqual(missingSentences(page, AFTER_TRIALS), []);
  assert.ok(SKILL_TEXT('SKILL.md').includes('give this way only when the project has a `package.json`'), 'the skill gives the install into the project under the same condition');
});

// The measurement of the page: its script reads the JSON of a full check by a candidate from a folder.
async function measuredBy(dir: string, repo: string, candidate: string): Promise<string[]> {
  const script = blocksOf(readFileSync(join(ROOT, 'docs', 'agent-setup.md'), 'utf8')).find(({ key }) => key === 'block 1 under "Measure a law that is not in force"');
  assert.ok(script, 'the page holds the script of the measurement');
  write(dir, 'keep/uses.mjs', `${script.text}\n`);
  write(dir, 'keep/candidate/law.yaml', candidate);
  const run = await lawcheck(repo, ['check', '--full', '--base', 'HEAD', '--law', join(dir, 'keep', 'candidate'), '--json']);
  return execFileSync(process.execPath, [join(dir, 'keep', 'uses.mjs')], { input: run.stdout, encoding: 'utf8' }).trimEnd().split('\n');
}

// One file name for each language and each ending that differs in the script of the page.
const CODE = ['a.ts', 'a.tsx', 'a.mts', 'a.js', 'a.cjs', 'a.jsx', 'a.vue', 'a.svelte', 'a.py', 'a.go', 'a.rs', 'a.java', 'a.kt', 'a.kts', 'a.cs', 'a.c', 'a.h', 'a.cpp', 'a.cc', 'a.hpp', 'a.php', 'a.rb', 'a.rake', 'a.css', 'a.scss', 'a.html', 'a.swift', 'a.sh', 'a.bash', 'a.zsh', 'a.bats'];
const untypedLines = (table: string[]): string[] => table.filter((line) => line.startsWith('untyped: ')).sort();

test('test 2431: the measurement of the setup page names each code file without a type in every language Lawcheck reads, counts the other files by folder, counts the code files by folder past 40 of them, and shows no binary and no ignored file', async () => {
  const required = /^required: .*$/m.exec(sectionOf(readFileSync(join(ROOT, 'docs', 'agent-setup.md'), 'utf8'), '5. Measure the uses between types'))?.[0];
  assert.ok(required, 'the candidate of step 5 has a required');
  await inTemp(async (dir) => {
    const named = CODE.map((name) => `tools/gen/${name}`);
    const notes = Array.from({ length: 60 }, (_, i) => `notes/${i % 2}/${i}.txt`);
    const files = [...named, ...notes, 'vendor/v.js'];
    const repo = newRepository(dir, { ...Object.fromEntries(files.map((path) => [path, '\n'])), 'src/a.ts': 'export const a = 1;\n', 'images/a.png': '\0\0' });
    const law = 'lawcheck: 0.1.0\n\nignored: ["vendor/**"]\n\ntypes:\n  src:\n    paths: ["src/**"]\n';
    write(repo, '.lawcheck/law.yaml', law);
    const candidate = law.replace('\nignored', `\n${required}\nignored`);
    const others = ['untyped: other files in ./  1 file', 'untyped: other files in notes/  60 files'];
    assert.deepEqual(untypedLines(await measuredBy(dir, repo, candidate)), [...named.map((path) => `untyped: ${path}  1 file`), ...others].sort());
    assert.match((await lawcheck(repo, ['doctor'])).stdout, new RegExp(`^ok  types  1 of ${CODE.length + 1} code files has a type;`, 'm'), 'doctor takes the same files for code');
    for (let i = 0; i < 10; i++) write(repo, `tools/more/deep/${i}.py`, '\n');
    assert.deepEqual(untypedLines(await measuredBy(dir, repo, candidate)), [`untyped: code files in tools/gen/  ${CODE.length} files`, 'untyped: code files in tools/more/  10 files', ...others].sort());
  });
});

test('test 2432: a written rule between two folders of one package shows in the measurement of the setup page only once each folder is a type of its own', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { 'shop/pricing/sum.ts': "import { view } from '../screens/view';\n\nexport const sum = view;\n", 'shop/screens/view.ts': 'export const view = 1;\n', 'shop/index.ts': 'export {};\n' });
    const law = (types: string): string => `lawcheck: 0.1.0\n\ntypes:\n${types}`;
    const type = (id: string, paths: string): string => `  ${id}:\n    paths: [${paths}]\n    may_use: [${id}]\n`;
    const whole = law(type('shop', '"shop/**"'));
    write(repo, '.lawcheck/law.yaml', whole);
    assert.deepEqual(await measuredBy(dir, repo, whole), ['unresolved uses: none']);
    const split = law(type('shop', '"shop/**", "!shop/pricing/**", "!shop/screens/**"') + type('shop-pricing', '"shop/pricing/**"') + type('shop-screens', '"shop/screens/**"'));
    assert.deepEqual(await measuredBy(dir, repo, split), ['shop-pricing -> shop-screens  1 file  1 use', '  shop/pricing/sum.ts:1', 'unresolved uses: none']);
  });
});

test('test 1352: package.json, the marketplace, its plugin entry and the three plugin manifests open with the same promise, and every plugin manifest names https://chrisdudek.com/toolbox/lawcheck as its homepage', () => {
  const read = (path: string) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
  const promise = 'Your AI agent must follow your rules.';
  const marketplace = read('.claude-plugin/marketplace.json');
  const manifests = ['plugin/.claude-plugin/plugin.json', 'plugin/.codex-plugin/plugin.json', 'plugin/.plugin/plugin.json'].map(read);
  for (const description of [read('package.json').description, marketplace.description, marketplace.plugins[0].description, ...manifests.map((manifest) => manifest.description)]) assert.ok(description.startsWith(promise), description);
  assert.ok(read('package.json').description.length <= 255, `npm cuts a description after 255 characters, and package.json has ${read('package.json').description.length}`);
  assert.equal(read('package.json').homepage, 'https://chrisdudek.com/toolbox/lawcheck');
  for (const manifest of manifests) assert.equal(manifest.homepage, 'https://chrisdudek.com/toolbox/lawcheck');
});
