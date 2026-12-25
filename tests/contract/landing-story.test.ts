import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { GIT_ENV, git, inTemp, lawcheck, write } from '../acceptance/helpers.ts';
import { ROOT } from '../harness/sets.ts';
import { build, filled, recordProblems, site } from '../../site/landing/build.mjs';
import { phoneProblems, problems, siteProblems } from '../../site/landing/check.mjs';
import { apply, edits, mend, prose, shop } from '../../site/landing/edits.mjs';
import { facts, languagesOf, pageFactProblems, pilotOf } from '../../site/landing/facts.ts';
import { author } from '../../site/landing/page/facts/author.js';
import { commands } from '../../site/landing/page/facts/commands.js';
import { languages } from '../../site/landing/page/facts/languages.js';
import { links } from '../../site/landing/page/facts/links.js';
import { product } from '../../site/landing/page/facts/product.js';
import { hashOf, judgedOf, sources } from '../../site/landing/sources.mjs';
import { read } from './landing-bench.ts';

interface Printed {
  command: string;
  exit: number;
  output: string;
}
interface Change {
  id: string;
  tests: { tests: number; pass: number };
  check: Printed;
  files: Record<string, string>;
}
interface Record_ {
  lawcheck: string;
  from: string;
  clean: { tests: Change['tests']; check: Printed };
  edits: Change[];
  mended: Change;
  prose: Record<'clean' | 'plain' | 'check', Printed> & { of: string; rule: string; verdicts: string };
  shop: Record<'first' | 'commit' | 'debt', Printed>;
}
type Edit = { file: string; from: string | null; to: string };

const VERSION = (JSON.parse(read('package.json')) as { version: string }).version;
const record = JSON.parse(read('site/landing/record.json')) as Record_;
const AGAIN = 'run npm run build, then node site/landing/record.mjs';

function repository(dir: string, files: Record<string, string>): string {
  const repo = join(dir, 'repo');
  mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  for (const [path, text] of Object.entries(files)) write(repo, path, text);
  save(repo);
  return repo;
}

function save(repo: string): void {
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'x');
}

function change(repo: string, changes: Edit[]): void {
  for (const one of changes) write(repo, one.file, apply(one.from === null ? '' : readFileSync(join(repo, one.file), 'utf8'), one));
  git(repo, 'add', '-A');
}

const thePage = (): Record<string, string> => ({ ...sources(), 'package.json': '{ "type": "module" }\n' });

async function prints(repo: string, wanted: Printed, args = wanted.command.split(' ').slice(1)): Promise<void> {
  const run = await lawcheck(repo, args);
  assert.deepEqual({ exit: run.code, output: run.stdout.trimEnd() }, { exit: wanted.exit, output: wanted.output });
}

function passes(repo: string, wanted: Change['tests']): void {
  const env = { ...GIT_ENV };
  delete env.NODE_TEST_CONTEXT;
  const { stdout } = spawnSync(process.execPath, ['--test', '--test-reporter=tap'], { cwd: repo, encoding: 'utf8', env });
  const count = (word: string): number => Number(new RegExp(`^# ${word} (\\d+)$`, 'm').exec(stdout)?.[1]);
  assert.deepEqual({ tests: count('tests'), pass: count('pass'), fail: count('fail') }, { tests: wanted.tests, pass: wanted.tests, fail: 0 }, stdout);
}

test('test 2487: the outputs on the landing page were recorded with the version of package.json, from the files the page has now, and the model answered about the sentences and the facts it has now; a record of another version, or one made before a file changed, is named (control)', () => {
  const files = sources();
  assert.deepEqual(recordProblems(record, VERSION, files), []);
  const rule = `.lawcheck/rules/${prose.rule}.md`;
  const withRule = { ...files, [rule]: prose.changes.find(({ file }) => file === rule)!.to };
  assert.equal(record.prose.of, judgedOf(withRule, { edits, prose }, apply));
  assert.notEqual(record.prose.of, judgedOf({ ...withRule, 'page/facts/product.js': '' }, { edits, prose }, apply));

  assert.deepEqual(recordProblems({ ...record, lawcheck: '0.0.1' }, VERSION, files), [`site/landing/record.json holds the output of Lawcheck 0.0.1, and package.json says ${VERSION}: ${AGAIN}`]);
  const stale = `site/landing/record.json was made from other files than page/, law/, tests/ and edits.mjs hold now: ${AGAIN}`;
  for (const name of ['page/parts/nav.js', '.lawcheck/law.yaml', 'tests/page-test.js']) assert.deepEqual(recordProblems(record, VERSION, { ...files, [name]: `${files[name]} ` }), [stale], name);
  assert.deepEqual(recordProblems(record, VERSION, files, { edits: edits.slice(1), mend, prose, shop }), [stale]);
  assert.equal(record.from, hashOf(files, { edits, mend, prose, shop }));
});

test('test 2488: each change the scripted agent makes on the landing page, and the one that mends it, prints with this build what the page shows for it, and the tests of the page pass after it as the page says', async () => {
  assert.deepEqual(record.edits.map(({ id }) => id), edits.map(({ id }) => id));
  for (const edit of edits) {
    const shown = record.edits.find(({ id }) => id === edit.id)!;
    await inTemp(async (dir) => {
      const repo = repository(dir, thePage());
      git(repo, 'checkout', '-q', '-b', 'agent');
      change(repo, edit.changes);
      for (const [file, text] of Object.entries(shown.files)) assert.equal(readFileSync(join(repo, file), 'utf8'), text, `${edit.id}: ${file}`);
      passes(repo, shown.tests);
      await prints(repo, shown.check);
      if (edit.id !== mend.of) return;
      save(repo);
      change(repo, mend.changes);
      for (const [file, text] of Object.entries(record.mended.files)) assert.equal(readFileSync(join(repo, file), 'utf8'), text, `the mend: ${file}`);
      passes(repo, record.mended.tests);
      await prints(repo, record.mended.check);
    });
  }
});

test('test 2489: the page as it stands passes its own tests and its own law, and with the rule in prose and the saved passes it passes too, while the untrue sentence has no saved pass', async () => {
  await inTemp(async (dir) => {
    const repo = repository(dir, thePage());
    passes(repo, record.clean.tests);
    await prints(repo, record.clean.check);
    change(repo, [...prose.changes, { file: '.lawcheck/verdicts', from: null, to: record.prose.verdicts }]);
    save(repo);
    assert.equal(record.prose.rule, readFileSync(join(repo, `.lawcheck/rules/${prose.rule}.md`), 'utf8').trimEnd());
    await prints(repo, record.prose.clean);
    git(repo, 'checkout', '-q', '-b', 'agent');
    change(repo, edits.find(({ id }) => id === prose.of)!.changes);
    await prints(repo, record.prose.plain);
  });
});

test('test 2490: the small shop of the landing page prints with this build what the page shows: nothing at first, the forbidden use at the commit, and the old use as debt', async () => {
  await inTemp(async (dir) => {
    const repo = repository(dir, shop.code);
    for (const [file, text] of Object.entries(shop.law)) write(repo, file, text);
    save(repo);
    await prints(repo, record.shop.first);
    git(repo, 'checkout', '-q', '-b', 'price');
    for (const [file, text] of Object.entries(shop.change)) write(repo, file, text);
    git(repo, 'add', '-A');
    const hook = shop.law['.githooks/pre-commit'].split('\n')[1]!;
    await prints(repo, record.shop.commit, hook.split(' ').slice(1));
    git(repo, 'checkout', '-q', '--force', '-b', 'report', 'main');
    for (const [file, text] of Object.entries(shop.old)) write(repo, file, text);
    git(repo, 'add', '-A');
    await prints(repo, record.shop.debt);
  });
});

test('test 2491: the build of the landing page stops at a place with no fact, at a fact with no place, at a page of the documentation that is not there, and when README.md no longer lists the languages or the pilot counts other sessions than it says (control)', () => {
  assert.deepEqual(filled({ 'a.html': '<p>{{version}} {{doc:install}}</p>' }, { version: '1.2.3' }), { 'a.html': '<p>1.2.3 https://docs.lawcheck.dev/install.html</p>' });
  assert.throws(() => filled({ 'a.html': '{{version}} {{pilot}}' }, { version: '1.2.3' }), { message: 'site/landing: a.html has the place {{pilot}}, and build.mjs has nothing for it' });
  assert.throws(() => filled({ 'a.html': '{{version}}' }, { version: '1.2.3', pilot: 'x' }), { message: 'site/landing: no page has a place for {{pilot}}' });
  assert.throws(() => filled({ 'a.html': '{{doc:pricing}}' }, {}), { message: 'site/landing: the page links to "pricing" in the documentation, which docs/topics.json does not name' });

  assert.deepEqual(languagesOf('It reads uses in three languages: Go, C# and C++.'), { word: 'three', names: ['Go', 'C#', 'C++'] });
  assert.throws(() => languagesOf('It reads uses in four languages: Go, C# and C++.'), { message: 'site/landing: README.md says four languages and lists 3' });
  assert.throws(() => languagesOf('It reads Go.'), { message: 'site/landing: README.md no longer lists the languages after "in <number> languages:"' });

  const sessions = [{ arm: 'a', apiImports: ['x'] }, { arm: 'a', apiImports: [] }, { arm: 'b', apiImports: ['x'] }];
  const said = 'In a pilot, 1 of 2 sessions did it (<a href="https://x/">one of them</a>).';
  assert.deepEqual(pilotOf(said, sessions), { linked: said, sentence: 'In a pilot, 1 of 2 sessions did it.', reached: [true, false] });
  assert.throws(() => pilotOf(said, sessions.slice(1)), { message: `site/landing: film/pilot.json counts 0 of 1 sessions, and README.md says: ${said}` });
});

test('test 2492: each fact in the small files of the landing page is what README.md, package.json and the links of the sites say, and one that says something else stops the build with its name (control)', () => {
  const own = { author, commands, languages, links, product };
  const shown = facts();
  assert.deepEqual(pageFactProblems(own, shown), []);
  assert.equal(shown.head.version, VERSION);
  assert.deepEqual(shown.install, ['npm install --global lawcheck']);
  const again = 'change the file, then run node site/landing/record.mjs';
  assert.deepEqual(pageFactProblems({ ...own, languages: ['Go'] }, { ...shown, languages: { word: 'two', names: ['Go', 'C'] } }), [`page/facts/languages.js says ["Go"], and the repository says ["Go","C"]: ${again}`]);
  const wrong = { ...own, author: { ...author, page: 'https://x/' }, commands: { install: 'npm i lawcheck' }, links: { ...links, npm: 'https://x/' }, product: { ...product, license: 'BSD license' } };
  assert.deepEqual(pageFactProblems(wrong, shown).map((problem) => problem.split(' ')[0]), ['page/facts/author.js', 'page/facts/commands.js', 'page/facts/links.js', 'page/facts/product.js']);
});

test('test 2493: the built landing page passes its whole check, with the version, the languages, the pilot and the install command of the repository in the text a reader gets without JavaScript', async () => {
  const { texts, fonts } = site();
  await inTemp(async (dir) => {
    const [modules, out] = [join(dir, 'modules'), join(dir, 'dist')];
    for (const { path } of fonts) {
      mkdirSync(dirname(join(modules, path)), { recursive: true });
      writeFileSync(join(modules, path), 'a font');
    }
    await build(out, modules);
    const { chapters } = JSON.parse(read('film/published.json')) as { chapters: unknown[] };
    assert.deepEqual([...problems(out, VERSION, chapters), ...phoneProblems(out), ...siteProblems(out, facts())], []);
    assert.equal(readFileSync(join(out, 'index.html'), 'utf8'), texts['index.html']);
  });
  const shown = facts();
  const plain = /<main id="plain"[\s\S]*<\/main>/.exec(texts['index.html']!)![0];
  for (const text of [...shown.install, ...shown.hook, ...shown.agents['Claude Code']!, shown.needs, shown.gate, shown.missed, shown.pilot.linked, `${shown.languages.word} languages`, `>${VERSION}<`]) assert.ok(plain.includes(text), text);
});

test('test 2494: what the landing page says about its own changes and its own law is what they are: how many changes there are on a wide screen and on a phone, how many passed, how many tests the page has, and the lines of the law in the story', () => {
  const html = read('site/landing/index.html');
  const words = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'];
  assert.ok(html.includes(`changes that I prepared, ${words[edits.length]} on a wide screen and ${words[edits.length - 1]} on a phone, and one mend.`));
  const passed = record.edits.filter(({ check }) => check.exit === 0).map(({ id }) => id);
  assert.deepEqual(passed, ['machine', 'brand']);
  assert.ok(html.includes('<p>Two of them passed the plain check. One is untrue and one is ugly, and both were mine to notice.</p>'));
  assert.equal(record.mended.check.exit, 0);
  assert.equal(record.clean.tests.tests, [...read('site/landing/tests/page-test.js').matchAll(/^test\('/gm)].length);

  const law = read('site/landing/law/law.yaml');
  const panel = /<dl class="law">([\s\S]*?)<\/dl>/.exec(html)![1]!;
  const lines = [...panel.matchAll(/<code>([\s\S]*?)<\/code>/g)].flatMap(([, code]) => code!.split('\n').map((line) => line.trim()));
  assert.equal(lines.length, 7);
  for (const line of lines) assert.ok(law.split('\n').some((row) => row.trim() === line), `law.yaml has the line ${line}`);
});

test('test 2495: the page\'s own law lies under a name that no Lawcheck takes for the law of its folder, and the two questions the scripts of the story ask about the screen are the ones its stylesheet asks', () => {
  const folders = readdirSync(join(ROOT, 'site'), { recursive: true, encoding: 'utf8' }).filter((path) => !path.includes('node_modules') && /(^|[\\/])\.lawcheck$/.test(path));
  assert.deepEqual(folders, []);
  const css = read('site/landing/style.css');
  const asked = [/matchMedia\('([^']+)'\)\.matches;\s*$/m.exec(read('site/landing/stage/state.mjs').split('export const low')[1]!)![1]!, /const UPRIGHT = '([^']+)'/.exec(read('site/landing/stage/tree.mjs'))![1]!];
  for (const query of asked) assert.ok(css.includes(`@media ${query} {`), query);
});
