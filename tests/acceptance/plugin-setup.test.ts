import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { ROOT } from './helpers.ts';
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

test('test 1352: package.json, the marketplace, its plugin entry and the three plugin manifests open with the same promise, and every plugin manifest names https://lawcheck.dev as its homepage', () => {
  const read = (path: string) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
  const promise = "Write your architecture rules once, and stop reading your agent's code to enforce them.";
  const marketplace = read('.claude-plugin/marketplace.json');
  const manifests = ['plugin/.claude-plugin/plugin.json', 'plugin/.codex-plugin/plugin.json', 'plugin/.plugin/plugin.json'].map(read);
  for (const description of [read('package.json').description, marketplace.description, marketplace.plugins[0].description, ...manifests.map((manifest) => manifest.description)]) assert.ok(description.startsWith(promise), description);
  assert.ok(read('package.json').description.length <= 255, `npm cuts a description after 255 characters, and package.json has ${read('package.json').description.length}`);
  assert.equal(read('package.json').homepage, 'https://lawcheck.dev');
  for (const manifest of manifests) assert.equal(manifest.homepage, 'https://lawcheck.dev');
});
