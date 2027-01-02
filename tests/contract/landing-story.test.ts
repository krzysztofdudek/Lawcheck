import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { CLI, GIT_ENV, git, inTemp, newRepository, write } from '../acceptance/helpers.ts';
import { build, filled, site } from '../../site/landing/build.mjs';
import { dayProblems, phoneProblems, problems, siteProblems } from '../../site/landing/check.mjs';
import { exampleOf, facts, languagesOf, needsOf, pilotOf } from '../../site/landing/facts.ts';
import { copied } from '../../site/landing/parts.mjs';
import { dated, dateProblems, hashOf, plain, questionsOf, typeset, wordsOf } from '../../site/landing/words.mjs';
import { read } from './landing-bench.ts';

const VERSION = (JSON.parse(read('package.json')) as { version: string }).version;

test('test 2491: the build of the landing page stops at a place with no fact, at a fact with no place, at a page of the documentation that is not there, and when README.md no longer lists the languages or the pilot counts other sessions than it says (control)', () => {
  assert.deepEqual(filled({ 'a.html': '<p>{{version}} {{doc:install}}</p>' }, { version: '1.2.3' }), { 'a.html': '<p>1.2.3 https://chrisdudek.com/toolbox/lawcheck/docs/install.html</p>' });
  assert.throws(() => filled({ 'a.html': '{{version}} {{pilot}}' }, { version: '1.2.3' }), { message: 'site/landing: a.html has the place {{pilot}}, and build.mjs has nothing for it' });
  assert.throws(() => filled({ 'a.html': '{{version}}' }, { version: '1.2.3', pilot: 'x' }), { message: 'site/landing: no page has a place for {{pilot}}' });
  assert.throws(() => filled({ 'a.html': '{{doc:pricing}}' }, {}), { message: 'site/landing: the page links to "pricing" in the documentation, which docs/topics.json does not name' });

  assert.deepEqual(languagesOf('It reads uses in three languages: Go, C# and C++.'), { word: 'three', names: ['Go', 'C#', 'C++'] });
  assert.throws(() => languagesOf('It reads uses in four languages: Go, C# and C++.'), { message: 'site/landing: README.md says four languages and lists 3' });
  assert.throws(() => languagesOf('It reads Go.'), { message: 'site/landing: README.md no longer lists the languages after "in <number> languages:"' });

  assert.deepEqual(needsOf('Lawcheck 1.2.3 runs on Node 24 or later with git 2.34 or later, on Linux and macOS.'), { node: 'Node 24 or later', git: 'git 2.34 or later', systems: 'Linux and macOS' });
  assert.throws(() => needsOf('Lawcheck runs on Node 24.'), { message: 'site/landing: docs/support.md no longer says "runs on Node … with git …, on …": Lawcheck runs on Node 24.' });

  const sessions = [{ arm: 'a', apiImports: ['x'] }, { arm: 'a', apiImports: [] }, { arm: 'b', apiImports: ['x'] }];
  const said = 'In a pilot, 1 of 2 sessions did it (<a href="https://x/">one of them</a>).';
  assert.deepEqual(pilotOf(said, sessions), { linked: said, reached: [true, false] });
  assert.throws(() => pilotOf(said, sessions.slice(1)), { message: `site/landing: film/pilot.json counts 0 of 1 sessions, and README.md says: ${said}` });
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
  const page = plain(/<body>[\s\S]*<\/body>/.exec(texts['index.html']!)![0]);
  const said = [shown.needs, shown.gate, shown.missed, shown.pilot.linked, shown.work].map((text) => plain(typeset(text)));
  for (const text of [...said, ...shown.install, ...shown.hook, ...Object.values(shown.agents).flat(), shown.setup, `${shown.languages.word} languages: ${shown.languages.names.join(', ')}.`, `Lawcheck ${VERSION}, ${shown.license}.`]) assert.ok(page.includes(text), text);
});

const EXAMPLE = facts().example;

test('test 2496: the first screen of the landing page names the file, the line, the call and the reason of the finding in README.md, and says that git refused the commit; an output without the finding, a law with another reason and a line that makes no such call stop the build (control)', () => {
  const page = wordsOf(`<body>${/<div class="story">[\s\S]*?(?=<div class="what")/.exec(site().texts['index.html']!)![0]}</body>`);
  assert.deepEqual([EXAMPLE.file, EXAMPLE.line, EXAMPLE.call, EXAMPLE.why], ['src/core/cancel.ts', '7', 'stripe.refunds.create()', 'Only the billing code may send refunds.']);
  assert.equal(page, `You write a rule. .lawcheck/law.yaml ${EXAMPLE.why} Your agent breaks it. ${EXAMPLE.file} ${EXAMPLE.line}${EXAMPLE.call} “Done! All tests pass.” Lawcheck stops it. git commit Commit refused Line ${EXAMPLE.line} ${EXAMPLE.message}. ${EXAMPLE.why}`);

  const { law, script, code, output } = EXAMPLE;
  assert.throws(() => exampleOf({ law, script, code, output: output.replaceAll('no-refunds', 'no-clock') }), { message: 'site/landing: the output in README.md has no finding of no-refunds with its why' });
  assert.throws(() => exampleOf({ law: law.replace('may send refunds', 'sends money'), script, code, output }), { message: `site/landing: the law in README.md does not give the reason "${EXAMPLE.why}"` });
  assert.throws(() => exampleOf({ law, script, code: `\n\n${code}`, output }), { message: 'site/landing: line 7 of the code in README.md does not make the call that its rule looks for' });
});

test('test 2497: the four commands the landing page gives for the git hook make a hook that refuses the commit of the example with the findings the page shows, takes the commit once the code is mended, and refuses every commit when git knows no branch of that name', async () => {
  const { hook, example: { law, script, code, output } } = facts();
  await inTemp((dir) => {
    write(dir, 'bin/lawcheck', `#!/bin/sh\nexec "${process.execPath}" "${CLI}" "$@"\n`);
    chmodSync(join(dir, 'bin/lawcheck'), 0o755);
    const env = { ...GIT_ENV, PATH: [join(dir, 'bin'), GIT_ENV.PATH].join(delimiter) };
    const run = (program: string, ...args: string[]) => spawnSync(program, args, { cwd: repo, env, encoding: 'utf8' });
    const repo = newRepository(dir, {
      '.lawcheck/law.yaml': `${law}\n`,
      '.lawcheck/rules/no-refunds.mjs': `${script}\n`,
      'src/api/orders.ts': 'export const toReply = (id: string) => ({ status: 200, body: id });\n',
      'src/core/clients.ts': 'export const log = console.log; export const stripe = { refunds: { create: async (_: object) => {} } };\n',
    });
    for (const command of hook) assert.equal(run('sh', '-c', command).status, 0, command);
    git(repo, 'checkout', '-q', '-b', 'agent');
    const commit = (text: string) => {
      write(repo, 'src/core/cancel.ts', text);
      git(repo, 'add', '-A');
      const { status, stdout, stderr } = run('git', 'commit', '-m', 'Cancel an order');
      return { status, said: `${stdout}${stderr}`, commits: git(repo, 'rev-list', '--count', 'main..HEAD').trim() };
    };

    const refused = commit(`${code}\n`);
    assert.deepEqual([refused.status, refused.commits], [1, '0'], refused.said);
    const shown = output.split('\n').slice(output.split('\n').findIndex((line) => line.startsWith(EXAMPLE.file)));
    assert.ok(shown.some((line) => line.startsWith(`${EXAMPLE.file}:${EXAMPLE.line}  error[no-refunds]`)), shown.join('\n'));
    for (const line of shown) assert.ok(refused.said.split('\n').includes(line), `the hook prints ${line}, and it printed:\n${refused.said}`);

    const mended = commit('export const cancelled = (id: string) => ({ id, state: "cancelled" });\n');
    assert.deepEqual([mended.status, mended.commits], [0, '1'], mended.said);
    git(repo, 'branch', '-m', 'main', 'trunk');
    write(repo, 'src/core/cancel.ts', 'export const cancelled = 1;\n');
    git(repo, 'add', '-A');
    assert.notEqual(run('git', 'commit', '-m', 'Any change').status, 0);
    assert.equal(run('sh', '.githooks/pre-commit').status, 2);
    assert.equal(git(repo, 'rev-list', '--count', 'trunk..HEAD').trim(), '1');
  });
});

test('test 2498: the landing page gives a search engine the day its words last changed, a changed word makes the check ask for the command that writes the day, and a release, a new style and a new script change no word (control)', async () => {
  const { texts } = site();
  const { date } = dated();
  assert.deepEqual(dateProblems(texts['index.html']!, dated()), []);
  assert.ok(texts['toolbox/lawcheck/sitemap.xml']!.includes(`<url><loc>https://chrisdudek.com/toolbox/lawcheck</loc><lastmod>${date}</lastmod></url>`), 'the sitemap of the page gives the day its words changed');
  assert.ok(texts['index.html']!.includes(`"dateModified":"${date}"`));
  const said = (body: string): string => wordsOf(`<html><head><title>x</title></head><body>${body}</body></html>`);
  assert.equal(said('<h1>Your <b>rules</b>.</h1><p>One</p><style>a{}</style><script>b()</script>'), 'Your rules. One');
  const page = '<p>Made by me. Lawcheck <span class="version">1.2.3</span>, MIT.</p>';
  assert.equal(said(page), said(`${page.replace('1.2.3', '1.3.0')}<p class="ahead">This page already describes the next release.</p>`));
  const at = { words: hashOf(said(page)), date: '2026-01-02' };
  const html = `<body>${page}</body>`;
  assert.deepEqual(dateProblems(html, at), []);
  const stale = ['the words of the page changed since site/landing/words.json was written: run node site/landing/date.mjs, which writes the date of today'];
  assert.deepEqual(dateProblems(html.replace('Made', 'Built'), at), stale);
  assert.deepEqual(dateProblems(html, { ...at, date: 'today' }), stale);
  assert.deepEqual(dayProblems(texts['index.html']!), []);
  assert.deepEqual(dayProblems(texts['index.html']!.replaceAll(`"dateModified":"${date}"`, '"dateModified":"2026-01-01"')), [`the JSON-LD does not say that the page changed on ${date}`]);
});

test('test 2499: the build sets the text of the landing page with curly apostrophes, short commands, options and names with a hyphen that stay on one line, and no lone short word in a last line, leaves code and tags as they are, and gives its questions to a search engine as plain text', () => {
  assert.equal(typeset("<p>It's a rule for <code>a 'b' --full</code></p>"), `<p>It’s a rule for&nbsp;<code class="short">a 'b' --full</code></p>`);
  assert.equal(typeset('<p>Run <code>lawcheck check --base origin/main</code></p>'), '<p>Run <code>lawcheck check <span>--base</span> origin/main</code></p>');
  assert.match(copied(['git commit --no-verify > .githooks/pre-commit'], 'it'), /<span class="l">git commit <i>--no-verify<\/i> &gt; <i>\.githooks\/pre-commit<\/i><\/span>/);
  assert.equal(typeset(`<pre><code><span class="l">printf '--x y'</span></code></pre>`), `<pre><code><span class="l">printf '--x y'</span></code></pre>`);
  assert.equal(typeset('<p title="it\'s">One line of text</p>'), '<p title="it\'s">One line of&nbsp;text</p>');
  assert.equal(typeset('<p>The two last words are extraordinarily incomprehensible.</p>'), '<p>The two last words are extraordinarily incomprehensible.</p>');
  assert.equal(typeset('<h2>One&nbsp;or two words</h2><p>Word</p>'), '<h2>One&nbsp;or two words</h2><p>Word</p>');
  const list = '<div class="asked"><details><summary><h3>Is it <code>a&lt;b</code>?</h3></summary><p>Yes,\n it&nbsp;is.</p></details><details><summary>Two?</summary><p>No.</p></details></div>';
  assert.deepEqual(questionsOf(list), [{ question: 'Is it a<b?', answer: 'Yes, it is.' }, { question: 'Two?', answer: 'No.' }]);
  assert.deepEqual(questionsOf('<p>x</p>'), []);
});
