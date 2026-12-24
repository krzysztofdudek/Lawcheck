import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { git, inTemp, lawcheck, newRepository, write } from '../acceptance/helpers.ts';
import { ROOT } from '../harness/sets.ts';
import { ALLOWED_NAMES } from './allowed-names.ts';
import { hero } from '../../film/hero/hero.mjs';
import { problems, tutorialProblems } from '../../site/landing/check.mjs';
import { edits } from '../../site/landing/edits.mjs';
import { Fragments } from '../../site/landing/fragments.ts';
import { page } from '../../site/landing/page/page.js';
import { card, cardTags, pages, png, read } from './landing-bench.ts';

const ALLOWED = new Set(Object.values(ALLOWED_NAMES).flat());

const TAKEN = ['governance', 'trust', 'control', 'confidence', 'AI-native', 'guardrails'];

// Codex's screen /hooks asks the user to trust the hooks of a plugin, so the landing page names that step in Codex's word.
const NAMED_STEPS = ['trust them in /hooks'];

const unescaped = (text: string): string => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

// The sentences a page of the site holds itself: no drawing, no block of code, no comment and no place that the build fills.
function sentencesIn(text: string): string {
  const words = text
    .replace(/<(pre|svg|script)\b[\s\S]*?<\/\1>|<dd><code>[\s\S]*?<\/code><\/dd>|```[\s\S]*?```/g, ' ')
    .replace(/<code>\s*([\s\S]*?)<\/code>/g, '`$1`')
    .replace(/<(?:title>|meta name="description" content=")([^<"]*)/g, '\n$1\n<')
    .replace(/\baria-label="([^"]*)"/g, '>\n$1\n<')
    .replace(/<[^>]+>/g, ' ');
  return unescaped(words).replace(/\{\{[\w:-]+\}\}/g, '');
}

function copyProblems(name: string, sentences: string): string[] {
  const out: string[] = [];
  const said = NAMED_STEPS.reduce((text, step) => text.replaceAll(step, ' '), sentences);
  for (const word of TAKEN) if (new RegExp(`(?<![\\w-])${word}(?![\\w-])`, 'i').test(said)) out.push(`${name}: the word ${word}`);
  const prose = sentences.replace(/`([^`]+)`/g, (_, span: string) => {
    const first = span.trim().split(/\s+/)[0]!;
    if (!ALLOWED.has(first)) out.push(`${name}: the name ${first}`);
    return ' ';
  });
  for (const [word] of prose.replace(/\b[\w.-]+\.(?:dev|com)\b/g, ' ').matchAll(/(?<![A-Za-z0-9_])[A-Z][A-Za-z0-9]*/g)) if (!ALLOWED.has(word)) out.push(`${name}: the name ${word}`);
  return out;
}

const PAGES = ['index.html', '404.html', 'llms.txt'];

test('test 780: the sentences of the landing page in index.html, 404.html, llms.txt, its parts and its prepared changes hold none of the six taken words, only names of the allow-list of README.md and docs/, and link only to pages of docs/topics.json', () => {
  for (const name of PAGES) {
    const text = read(`site/landing/${name}`);
    assert.deepEqual(copyProblems(name, sentencesIn(text)), []);
    for (const [, id] of text.matchAll(/\{\{doc:([\w-]+)\}\}/g)) assert.ok(pages.has(id!), `${name}: the page ${id} is not in docs/topics.json`);
    assert.deepEqual([...text.matchAll(/https:\/\/docs\.lawcheck\.dev\/[\w-]+/g)], [], `${name} names a page of the documentation as {{doc:<id>}}`);
  }
  for (const [name, draw] of Object.entries(page)) assert.deepEqual(copyProblems(name, sentencesIn(draw())), []);
  for (const { id, saw, because, found } of edits) assert.deepEqual(copyProblems(id, [saw, because, found].join('\n')), []);
});

test("test 780: control, a taken word and a name outside the allow-list are each caught in a sentence, a span of code, a label and the title, and a block of code, a drawing, a filled place and Codex's step of trusting the hooks in /hooks are not", () => {
  const planted = '<title>Guardrails for Acme agents</title><p aria-label="Zork">Run <code>zork now</code>. You can trust it.</p>';
  assert.deepEqual(copyProblems('p', sentencesIn(planted)), ['p: the word trust', 'p: the word guardrails', 'p: the name zork', 'p: the name Guardrails', 'p: the name Acme', 'p: the name Zork']);
  const quiet = '<pre>Acme trust</pre><svg><path d="M1 Acme"/></svg><p>{{pilot}} Codex asks you to trust them in /hooks.</p>\n```\nAcme\n```\n';
  assert.deepEqual(copyProblems('p', sentencesIn(quiet)), []);
});

const GOOD: Record<string, string | Buffer> = {
  'index.html': [
    '<title>Lawcheck: architecture and rule checks for coding agents</title>',
    '<meta name="description" content="Lawcheck checks your code against the architecture and rules you write down, and tells your coding agent which line breaks which rule.">',
    '<link rel="canonical" href="https://lawcheck.dev/">',
    '<meta property="og:type" content="website"><meta property="og:site_name" content="Lawcheck"><meta property="og:title" content="Lawcheck"><meta property="og:description" content="x"><meta property="og:url" content="https://lawcheck.dev/">',
    cardTags(),
    '<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite"},{"@type":"SoftwareApplication","softwareVersion":"1.2.3"}]}</script>',
    '<script type="module" src="/assets/x/stage/story.mjs"></script>',
    '<h1>When your agent breaks your architecture, it finds out before you do.</h1><noscript><a href="#source">Below</a></noscript>',
    '<main id="plain" tabindex="-1"><pre><b>FAIL</b> a.js:1</pre><pre>PASS</pre><span class="version">1.2.3</span></main>',
  ].join('\n'),
  'assets/x/stage/story.mjs': "import { slide } from './slide.mjs';\n",
  'assets/x/stage/slide.mjs': 'export const slide = 1;\n',
  'assets/x/edits/nav/page/parts/nav.js': 'export const nav = () => 1;\n',
  'assets/x/edits/mended/page/parts/nav.js': 'export const nav = () => 2;\n',
  'assets/x/record.json': '{"edits":[{"id":"nav","check":{"output":"FAIL a.js:1"}}],"mended":{"id":"mended","check":{"output":"PASS"}}}',
  'og.png': png(1200, 630),
  '404.html': '<h1>This address has no page.</h1><a href="/">Lawcheck home</a>',
  'robots.txt': 'User-agent: *\nAllow: /\n\nSitemap: https://lawcheck.dev/sitemap.xml\n',
  'sitemap.xml': '<urlset><url><loc>https://lawcheck.dev/</loc></url></urlset>',
  'vercel.json': '{"redirects":[{"source":"/:page(install)","destination":"https://docs.lawcheck.dev/:page.html","permanent":true}]}',
};

function built(files: Record<string, string | Buffer>): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'lawcheck-landing-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(join(dir, name, '..'), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    return problems(dir, '1.2.3');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('test 781: the check of the built landing page passes a page with its head, its JSON-LD, its 404 page, robots.txt, sitemap.xml and vercel.json, and names each fault planted in one (control)', () => {
  assert.deepEqual(built(GOOD), []);
  const index = GOOD['index.html'] as string;
  assert.deepEqual(built({ ...GOOD, 'index.html': index.replace('<h1>', '<h1>x</h1><h1>') }), ['index.html has 2 h1 elements, not one']);
  assert.deepEqual(built({ ...GOOD, 'index.html': index.replace('https://lawcheck.dev/">', 'https://lawcheck.dev/quick-start">') }), ['the canonical address is ["https://lawcheck.dev/quick-start"], not https://lawcheck.dev/ once']);
  assert.deepEqual(built({ ...GOOD, 'index.html': index.replace('"softwareVersion":"1.2.3"', '"softwareVersion":"1.2.2","aggregateRating":{}') }), ['the JSON-LD names the version 1.2.2, not 1.2.3', 'the JSON-LD holds a rating or a review']);
  assert.deepEqual(built({ ...GOOD, 'index.html': index.replace('>1.2.3<', '>1.2<') }), ['index.html does not show the version 1.2.3']);
  assert.deepEqual(built({ ...GOOD, '404.html': '<h1>x</h1><script type="module" src="/app.js"></script>' }), ['404.html has no link to /', '404.html loads the app, which would replace its text', '404.html loads /app.js, and there is no such file']);
  assert.deepEqual(built({ ...GOOD, 'vercel.json': '{' }), ['vercel.json is missing or does not parse']);
  assert.deepEqual(built({ ...GOOD, 'index.html': index.replace(/<meta name="twitter:card"[^>]*>/, '') }), ['index.html: twitter:card is [], not summary_large_image once']);
  assert.deepEqual(built({ ...GOOD, 'og.png': png(1200, 600) }), ['og.png is 1200 by 600, not 1200 by 630']);
  assert.deepEqual(built({ 'index.html': index }), ['og.png is missing', 'assets/x/record.json is missing', '404.html is missing', 'robots.txt does not name the sitemap', 'sitemap.xml does not hold https://lawcheck.dev/', 'vercel.json is missing or does not parse', 'index.html loads /assets/x/stage/story.mjs, and there is no such file']);
});

test('test 2486: the check of the built landing page wants every address it loads on its own host and in the folder, every module of the story and of each change, and the plain part open with what Lawcheck printed for each change, and names each fault planted in one (control)', () => {
  const index = GOOD['index.html'] as string;
  const withIndex = (change: (text: string) => string): string[] => built({ ...GOOD, 'index.html': change(index) });
  const without = (name: string): string[] => built(Object.fromEntries(Object.entries(GOOD).filter(([path]) => path !== name)));
  assert.deepEqual(withIndex((text) => `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">${text}`), ['index.html loads https://fonts.googleapis.com/css2?family=Inter from another host']);
  assert.deepEqual(withIndex((text) => `<img src="/film/x.jpg">${text}`), ['index.html loads /film/x.jpg, and there is no such file']);
  assert.deepEqual(withIndex((text) => text.replace('Below', '{{pilot}}')), ['index.html has a place that the build did not fill']);
  assert.deepEqual(built({ ...GOOD, 'assets/x/style.css': "@import url('https://fonts.googleapis.com/x');a{background:url(\"fonts/a.woff2\")}b{background:url(data:x)}" }), ['assets/x/style.css loads https://fonts.googleapis.com/x from another host', 'assets/x/style.css loads fonts/a.woff2, and there is no such file']);
  assert.deepEqual(without('assets/x/stage/slide.mjs'), ['site/landing: a module imports stage/slide.mjs, and there is no such file']);
  assert.deepEqual(without('assets/x/edits/nav/page/parts/nav.js'), ['the files of the change nav are missing']);
  assert.deepEqual(without('assets/x/record.json'), ['assets/x/record.json is missing']);
  assert.deepEqual(withIndex((text) => text.replace(/<script type="module"[^>]*><\/script>/, '')), ['index.html does not start the story']);
  assert.deepEqual(withIndex((text) => text.replace('<main id="plain"', '<main id="plain" hidden')), ['the plain part of index.html is closed before a script runs']);
  assert.deepEqual(withIndex((text) => text.replace('<main id="plain"', '<main id="other"')), ['index.html has no plain part, main#plain']);
  assert.deepEqual(withIndex((text) => text.replace(/<noscript>.*<\/noscript>/, '')), ['index.html does not lead a reader without JavaScript to the changes']);
  assert.deepEqual(withIndex((text) => text.replace('a.js:1', 'a.js:2')), ['the plain part does not show what Lawcheck printed for the change nav']);
});

const CHAPTERS = [
  { page: 'quick-start', files: { mp4: { name: 'quick-start.mp4' }, vtt: { name: 'quick-start.vtt' }, jpg: { name: 'quick-start.jpg' } } },
  { page: 'ci', files: { mp4: { name: 'ci.mp4' }, vtt: { name: 'ci.vtt' }, jpg: { name: 'ci.jpg' } } },
];

const TUTORIAL = `<section id="tutorial" aria-labelledby="tutorial-heading"><div class="chapters">${CHAPTERS.map((chapter) => card(chapter.page)).join('')}</div></section>`;

function tutorialOf(index: string, chapters: unknown[], present: string[]): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'lawcheck-tutorial-'));
  try {
    mkdirSync(join(dir, 'film'));
    for (const name of present) writeFileSync(join(dir, 'film', name), 'x');
    return tutorialProblems(index, dir, chapters);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('test 1034: the check of the built landing page wants the section #tutorial with one card per listed chapter, in order, each linking to its page and showing its still once scrolled to, every file of each chapter served for the docs site, and no video or track of a chapter in the page, and wants no such section when no chapter is listed (control)', () => {
  const files = CHAPTERS.flatMap((chapter) => Object.values(chapter.files).map((file) => file.name));
  assert.deepEqual(tutorialOf(TUTORIAL, CHAPTERS, files), []);
  assert.deepEqual(tutorialOf('<main></main>', [], []), []);
  assert.deepEqual(tutorialOf(TUTORIAL, [], []), ['index.html shows the tutorial, and film/published.json lists no chapter']);
  assert.deepEqual(tutorialOf('<main></main>', CHAPTERS, files), ['index.html has 0 sections with the id tutorial, not one', 'the tutorial shows the chapters [], and film/published.json lists [quick-start, ci]', 'the card of the chapter quick-start has no link to its page', 'the card of the chapter quick-start does not show /film/quick-start.jpg', 'the card of the chapter ci has no link to its page', 'the card of the chapter ci does not show /film/ci.jpg']);
  assert.deepEqual(tutorialOf(`<section id="tutorial">${card('ci')}${card('quick-start')}</section>`, CHAPTERS, files), ['the tutorial shows the chapters [ci, quick-start], and film/published.json lists [quick-start, ci]']);
  assert.deepEqual(tutorialOf(TUTORIAL, CHAPTERS, files.filter((name) => name !== 'ci.mp4')), ['film/ci.mp4 of the chapter ci is missing']);
  assert.deepEqual(tutorialOf(TUTORIAL.replace('href="https://docs.lawcheck.dev/ci.html"', 'href="https://docs.lawcheck.dev/index.html"'), CHAPTERS, files), ['the card of the chapter ci has no link to its page']);
  assert.deepEqual(tutorialOf(TUTORIAL.replace('src="/film/ci.jpg"', 'src="/film/quick-start.jpg"'), CHAPTERS, files), ['the card of the chapter ci does not show /film/ci.jpg']);
  assert.deepEqual(tutorialOf(TUTORIAL.replace('<img alt="" loading="lazy" src="/film/ci.jpg"', '<img alt="" src="/film/ci.jpg"'), CHAPTERS, files), ['the still of the chapter ci loads before it is scrolled to']);
  assert.deepEqual(tutorialOf(`${TUTORIAL}<video><source src="/film/ci.mp4" type="video/mp4"></video>`, CHAPTERS, files), ['index.html loads a video or a track of a chapter']);
});

const heroText = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function heroOutput(): string[] {
  const model = hero('<svg></svg>', { docs: 'https://docs.lawcheck.dev/', github: 'https://github.com/krzysztofdudek/Lawcheck' });
  const shown = new Set<string>();
  for (let tenth = 0; tenth < model.length * 10; tenth++) {
    const scene = model.frame(tenth / 10).scene;
    for (const match of scene.matchAll(/<span class="real2">([\s\S]*?)<\/span><\/div>|<div class="mono pd">([\s\S]*?)<\/div>|<div class="head pass">([\s\S]*?)<\/div>/g)) shown.add(heroText(match[1] ?? match[2] ?? match[3]!));
  }
  return [...shown];
}

test('test 1510: every finding the hero shows is a line that lawcheck check --base main prints on the sample film/hero/README.md describes, that README lists the same findings, the fix the hero shows passes with the line of the passing pull request, and docs/ci.md shows that line', async () => {
  const shown = heroOutput();
  const findings = shown.filter((line) => /^\S+:\d+  error\[[\w-]+\]  /.test(line));
  const passes = shown.filter((line) => line.startsWith('lawcheck: PASS'));
  assert.equal(findings.length + passes.length, shown.length, `the hero shows only findings and passing lines as output: ${shown.join(' | ')}`);
  assert.equal(findings.length, 2, `the hero shows its two findings: ${shown.join(' | ')}`);
  const fragments = new Fragments(ROOT);
  assert.deepEqual(findings.toSorted(), fragments.code('film/hero/README.md', 'Output of Lawcheck', 'src/core/').code.split('\n').toSorted(), 'film/hero/README.md lists each finding the hero shows');
  assert.deepEqual(passes.toSorted(), ['lawcheck: PASS', 'lawcheck: PASS  3 changed files (against origin/main)']);
  assert.ok(read('docs/ci.md').split('\n').includes('lawcheck: PASS  3 changed files (against origin/main)'), 'docs/ci.md shows the line of the passing pull request');

  const shop = join(ROOT, 'film', 'fixture', 'shop');
  const files = Object.fromEntries(
    readdirSync(shop, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        return [relative(shop, path).split(sep).join('/'), readFileSync(path, 'utf8')];
      }),
  );
  await inTemp(async (dir) => {
    const repo = newRepository(dir, {
      ...files,
      '.lawcheck/law.yaml': `${fragments.code('film/hero/README.md', 'The law and the rule of the sample', 'lawcheck: ').code}\n`,
      '.lawcheck/rules/no-clock.mjs': `${fragments.code('film/hero/README.md', 'The law and the rule of the sample', 'export function check').code}\n`,
    });
    write(repo, 'src/core/loyalty.ts', ['import { formatMoney } from "../api/format.ts";', '', 'export function loyaltyPrice(cents: number): string {', '  return formatMoney(Math.round(cents * 0.95));', '}', '', 'export function isBirthday(day: number): boolean {', '  const rate = 1;', '  const today = new Date();', '  return today.getDate() === day * rate;', '}', ''].join('\n'));
    git(repo, 'add', '-A');
    const run = await lawcheck(repo, ['check', '--base', 'main']);
    assert.equal(run.code, 1, run.stdout);
    const printed = run.stdout.split('\n');
    for (const line of findings) assert.ok(printed.includes(line), `lawcheck check --base main prints ${line}, and it printed:\n${run.stdout}`);

    const format = readFileSync(join(repo, 'src/api/format.ts'), 'utf8');
    write(repo, 'src/core/money.ts', format);
    write(repo, 'src/api/format.ts', 'export { formatMoney } from "../core/money.ts";\n');
    write(repo, 'src/core/loyalty.ts', ['import { formatMoney } from "./money.ts";', '', 'export function loyaltyPrice(cents: number): string {', '  return formatMoney(Math.round(cents * 0.95));', '}', '', 'export function isBirthday(day: number, now: Date): boolean {', '  const rate = 1;', '  const today = now;', '  return today.getDate() === day * rate;', '}', ''].join('\n'));
    git(repo, 'add', '-A');
    const fixed = await lawcheck(repo, ['check', '--base', 'main']);
    assert.equal(fixed.code, 0, fixed.stdout);
    assert.ok(fixed.stdout.split('\n').includes('lawcheck: PASS  3 changed files (against main)'), `the fix the hero shows passes on the same three files as the pull request, and lawcheck check --base main printed:\n${fixed.stdout}`);
  });
});

test('test 782: the landing page finds a paragraph, a sentence, an item of a list and a code block by its heading and its opening words, so one that is gone or one that starts like another stops the build, as a missing heading does (control)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lawcheck-fragments-'));
  try {
    const page = ['# Tool', '', 'It checks files. It needs Node 24.', '', 'The law is a file.', '', '```text', '$ tool check', '```', '', '- Uses. It reads imports', '  and calls.', '- Debt. It lists old findings.', ''];
    writeFileSync(join(dir, 'a.md'), page.join('\n'));
    writeFileSync(join(dir, 'b.md'), page.filter((line) => line !== 'The law is a file.').join('\n').replace('It checks files. ', '').replace('$ tool check', 'tool help'));
    writeFileSync(join(dir, 'c.md'), page.join('\n').replace('It needs Node 24.', 'It checks git.'));
    const fragments = new Fragments(dir);
    assert.equal(fragments.sentence('a.md', 'Tool', 'It needs'), 'It needs Node 24.');
    assert.equal(fragments.paragraph('a.md', 'Tool', 'The law'), 'The law is a file.');
    assert.deepEqual(fragments.code('a.md', 'Tool', '$ tool'), { lang: 'text', code: '$ tool check' });
    assert.equal(fragments.item('a.md', 'Tool', 'Uses.'), 'Uses. It reads imports and calls.');
    assert.throws(() => fragments.sentence('b.md', 'Tool', 'It checks'), { message: 'site/landing: b.md has 0 sentences under "Tool" that start with "It checks", and the landing page pulls exactly one' });
    assert.throws(() => fragments.paragraph('b.md', 'Tool', 'The law'), { message: 'site/landing: b.md has 0 paragraphs under "Tool" that start with "The law", and the landing page pulls exactly one' });
    assert.throws(() => fragments.code('b.md', 'Tool', '$ tool'), { message: 'site/landing: b.md has 0 code blocks under "Tool" that start with "$ tool", and the landing page pulls exactly one' });
    assert.throws(() => fragments.sentence('c.md', 'Tool', 'It checks'), { message: 'site/landing: c.md has 2 sentences under "Tool" that start with "It checks", and the landing page pulls exactly one' });
    assert.throws(() => fragments.paragraph('a.md', 'Limits', 'The law'), { message: 'site/landing: a.md has 0 headings "Limits", and the landing page pulls from exactly one' });
    assert.throws(() => fragments.item('a.md', 'Tool', 'Waivers.'), { message: 'site/landing: a.md has 0 items under "Tool" that start with "Waivers.", and the landing page pulls exactly one' });
    assert.throws(() => fragments.item('a.md', 'Tool', ''), { message: 'site/landing: a.md has 2 items under "Tool" that start with "", and the landing page pulls exactly one' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
