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
import { facts } from '../../site/landing/facts.ts';
import { Fragments } from '../../site/landing/fragments.ts';
import { factParts, tutorial } from '../../site/landing/parts.mjs';
import { card, cardTags, pages, png, read } from './landing-bench.ts';

const ALLOWED = new Set(Object.values(ALLOWED_NAMES).flat());

const TAKEN = ['governance', 'trust', 'control', 'confidence', 'AI-native', 'guardrails'];

// Codex's screen /hooks asks the user to trust the hook of a plugin, so docs/codex-cli.md and the landing page name that step in Codex's word.
const NAMED_STEPS = ['trust it in `/hooks`'];

const unescaped = (text: string): string => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

// The sentences a page of the site holds itself: no drawing, no block of code, no comment and no place that the build fills.
function sentencesIn(text: string): string {
  const words = text
    .replace(/<(pre|svg|script)\b[\s\S]*?<\/\1>|<dd><code>[\s\S]*?<\/code><\/dd>|```[\s\S]*?```/g, ' ')
    .replace(/<code>\{\{[\w:-]+\}\}<\/code>/g, ' ')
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

test('test 780: the sentences of the landing page in index.html, 404.html, llms.txt, the parts its build draws and its script hold none of the six taken words, only names of the allow-list of README.md and docs/, and link only to pages of docs/topics.json', () => {
  for (const name of PAGES) {
    const text = read(`site/landing/${name}`);
    assert.deepEqual(copyProblems(name, sentencesIn(text)), []);
    for (const [, id] of text.matchAll(/\{\{doc:([\w-]+)\}\}/g)) assert.ok(pages.has(id!), `${name}: the page ${id} is not in docs/topics.json`);
    assert.deepEqual([...text.matchAll(/https:\/\/docs\.lawcheck\.dev\/[\w-]+/g)], [], `${name} names a page of the documentation as {{doc:<id>}}`);
  }
  const shown = facts();
  const drawn = { ...factParts({ ...shown, head: { ...shown.head, ahead: true } }), tutorial: tutorial([{ page: 'ci', number: 1, title: 'CI', href: '/', poster: '/film/ci.jpg' }]) };
  assert.ok(drawn.ahead.includes('Unreleased'));
  // docs-names.test.ts judges the sentences of README.md, which the page repeats.
  const ofReadme = [shown.needs, shown.gate, shown.missed, shown.work, shown.pilot.linked];
  for (const [name, part] of Object.entries(drawn)) if (!ofReadme.includes(part)) assert.deepEqual(copyProblems(name, sentencesIn(part)), []);
  const said = [...read('site/landing/page.js').matchAll(/textContent = '([^']+)'/g)].map((match) => match[1]!);
  assert.deepEqual(said, ['Copied', 'Selected', 'Copy']);
  assert.deepEqual(copyProblems('page.js', said.join('\n')), []);
});

test("test 780: control, a taken word and a name outside the allow-list are each caught in a sentence, a span of code, a label and the title, and a block of code, a drawing, a filled place and Codex's step of trusting the hooks in /hooks are not", () => {
  const planted = '<title>Guardrails for Acme agents</title><p aria-label="Zork">Run <code>zork now</code>. You can trust it.</p>';
  assert.deepEqual(copyProblems('p', sentencesIn(planted)), ['p: the word trust', 'p: the word guardrails', 'p: the name zork', 'p: the name Guardrails', 'p: the name Acme', 'p: the name Zork']);
  const quiet = '<pre>Acme trust</pre><svg><path d="M1 Acme"/></svg><p>{{pilot}} Codex asks you to trust it in <code>/hooks</code>.</p>\n```\nAcme\n```\n';
  assert.deepEqual(copyProblems('p', sentencesIn(quiet)), []);
});

const GOOD: Record<string, string | Buffer> = {
  'index.html': [
    '<title>Lawcheck: your AI agent must follow your rules</title>',
    '<meta name="description" content="Lawcheck checks your code against the architecture and rules you write down, and tells your coding agent which line breaks which rule.">',
    '<link rel="canonical" href="https://chrisdudek.com/toolbox/lawcheck">',
    '<meta property="og:type" content="website"><meta property="og:site_name" content="Lawcheck"><meta property="og:title" content="Lawcheck"><meta property="og:description" content="x"><meta property="og:url" content="https://chrisdudek.com/toolbox/lawcheck">',
    cardTags(),
    '<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite"},{"@type":"SoftwareApplication","softwareVersion":"1.2.3"}]}</script>',
    '<meta name="robots" content="index, follow, max-image-preview:large">',
    '<style>@font-face{src:url(\'/assets/x/fonts/a.woff2\')}</style>',
    '<main id="main" tabindex="-1"><h1>Your AI agent <br><span aria-hidden="true"></span><b>must</b> follow your&nbsp;rules.</h1>',
    '<input type="radio" name="agent" id="agent-1" checked><label for="agent-1">Codex</label><div class="tab" data-for="Codex">',
    '<div class="copy"><pre><code><span class="l">npm install</span></code></pre><button type="button" data-copy aria-label="Copy">Copy</button></div></div>',
    '<span class="version">1.2.3</span></main>',
  ].join('\n'),
  'assets/x/fonts/a.woff2': 'a font',
  'og.png': png(1200, 630),
  '404.html': '<h1>This address has no page.</h1><a href="/toolbox/lawcheck">Lawcheck home</a>',
  'robots.txt': 'User-agent: *\nAllow: /\n',
  'toolbox/lawcheck/sitemap.xml': '<urlset><url><loc>https://chrisdudek.com/toolbox/lawcheck</loc></url></urlset>',
  'vercel.json': '{"redirects":[{"source":"/","destination":"https://chrisdudek.com/toolbox/lawcheck","permanent":false},{"source":"/:page(install)","destination":"https://chrisdudek.com/toolbox/lawcheck/docs/:page.html","permanent":true},{"source":"/sitemap.xml","destination":"https://chrisdudek.com/toolbox/lawcheck/sitemap.xml","permanent":false}]}',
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
  assert.deepEqual(built({ ...GOOD, 'index.html': index.replace('</main>', '<h1>x</h1></main>') }), ['index.html has 2 h1 elements, not one']);
  assert.deepEqual(built({ ...GOOD, 'index.html': index.replace('https://chrisdudek.com/toolbox/lawcheck">', 'https://chrisdudek.com/toolbox/lawcheck/quick-start">') }), ['the canonical address is ["https://chrisdudek.com/toolbox/lawcheck/quick-start"], not https://chrisdudek.com/toolbox/lawcheck once']);
  assert.deepEqual(built({ ...GOOD, 'index.html': index.replace('"softwareVersion":"1.2.3"', '"softwareVersion":"1.2.2","aggregateRating":{}') }), ['the JSON-LD names the version 1.2.2, not 1.2.3', 'the JSON-LD holds a rating or a review']);
  assert.deepEqual(built({ ...GOOD, 'index.html': index.replace('>1.2.3<', '>1.2<') }), ['index.html does not show the version 1.2.3']);
  assert.deepEqual(built({ ...GOOD, '404.html': '<h1>x</h1><script type="module" src="/app.js"></script>' }), ['404.html has no link to /toolbox/lawcheck', '404.html loads the app, which would replace its text', '404.html loads /app.js, and there is no such file']);
  assert.deepEqual(built({ ...GOOD, 'vercel.json': '{' }), ['vercel.json is missing or does not parse']);
  assert.deepEqual(built({ ...GOOD, 'sitemap.xml': '<urlset></urlset>' }), ['sitemap.xml lies at the root, where it redirects']);
  assert.deepEqual(built({ ...GOOD, 'toolbox/lawcheck/sitemap.xml': '<urlset></urlset>' }), ['toolbox/lawcheck/sitemap.xml is missing or does not list https://chrisdudek.com/toolbox/lawcheck']);
  assert.deepEqual(built({ ...GOOD, 'robots.txt': 'Sitemap: https://lawcheck.dev/sitemap.xml\n' }), ['robots.txt is missing or names a sitemap, and /sitemap.xml redirects']);
  assert.deepEqual(built({ ...GOOD, 'vercel.json': (GOOD['vercel.json'] as string).replace('"source":"/sitemap.xml"', '"source":"/x.xml"') }), ['vercel.json has no redirect from /sitemap.xml']);
  assert.deepEqual(built({ ...GOOD, 'vercel.json': (GOOD['vercel.json'] as string).replace('"source":"/"', '"source":"/x"') }), ['vercel.json has no redirect from / to https://chrisdudek.com/toolbox/lawcheck']);
  assert.deepEqual(built({ ...GOOD, 'index.html': index.replace(/<meta name="twitter:card"[^>]*>/, '') }), ['index.html: twitter:card is [], not summary_large_image once']);
  assert.deepEqual(built({ ...GOOD, 'og.png': png(1200, 600) }), ['og.png is 1200 by 600, not 1200 by 630']);
  assert.deepEqual(built({ 'index.html': index }), ['og.png is missing', '404.html is missing', 'robots.txt is missing or names a sitemap, and /sitemap.xml redirects', 'toolbox/lawcheck/sitemap.xml is missing or does not list https://chrisdudek.com/toolbox/lawcheck', 'vercel.json is missing or does not parse', 'index.html loads /assets/x/fonts/a.woff2, and there is no such file']);
});

test('test 2486: the check of the built landing page wants every address it loads on its own host and in the folder, a headline that reads must, every text and command open to a reader without JavaScript, and large previews of its picture, and names each fault planted in one (control)', () => {
  const index = GOOD['index.html'] as string;
  const withIndex = (change: (text: string) => string): string[] => built({ ...GOOD, 'index.html': change(index) });
  const without = (name: string): string[] => built(Object.fromEntries(Object.entries(GOOD).filter(([path]) => path !== name)));
  assert.deepEqual(withIndex((text) => `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">${text}`), ['index.html loads https://fonts.googleapis.com/css2?family=Inter from another host']);
  assert.deepEqual(withIndex((text) => `<img src="/film/x.jpg">${text}`), ['index.html loads /film/x.jpg, and there is no such file']);
  assert.deepEqual(withIndex((text) => text.replace('1.2.3</span></main>', '1.2.3</span>{{pilot}}</main>')), ['index.html has a place that the build did not fill']);
  assert.deepEqual(withIndex((text) => text.replace("url('/assets/x/fonts/a.woff2')", "url('https://fonts.googleapis.com/a')")), ['index.html loads https://fonts.googleapis.com/a from another host']);
  assert.deepEqual(built({ ...GOOD, 'assets/x/style.css': "@import url('https://fonts.googleapis.com/x');a{background:url(\"fonts/b.woff2\")}b{background:url(data:x)}" }), ['assets/x/style.css loads https://fonts.googleapis.com/x from another host', 'assets/x/style.css loads fonts/b.woff2, and there is no such file']);
  assert.deepEqual(without('assets/x/fonts/a.woff2'), ['index.html loads /assets/x/fonts/a.woff2, and there is no such file']);
  assert.deepEqual(withIndex((text) => text.replace('<b>must</b>', 'may <b>must</b>')), ['the h1 reads "Your AI agent may must follow your rules.", not "Your AI agent must follow your rules."']);
  assert.deepEqual(withIndex((text) => text.replace('<div class="tab"', '<div hidden class="tab"')), ['index.html hides a part from a reader without JavaScript', 'the choice Codex has no commands']);
  assert.deepEqual(withIndex((text) => text.replace('data-for="Codex"', 'data-for="Other"')), ['the choice Codex has no commands']);
  assert.deepEqual(withIndex((text) => text.replace('<pre><code><span class="l">npm install</span></code></pre>', '')), ['1 of 1 copy buttons have no command beside them']);
  assert.deepEqual(withIndex((text) => text.replace('<main id="main"', '<main id="other"')), ['index.html has no main#main']);
  assert.deepEqual(withIndex((text) => text.replace('max-image-preview:large', 'max-image-preview:none')), ['robots is ["index, follow, max-image-preview:none"], not once with a large preview of the picture']);
  assert.deepEqual(withIndex((text) => text.replace('content="index, follow', 'content="noindex, follow')), ['index.html says noindex']);
});

const CHAPTERS = [
  { page: 'quick-start', files: { mp4: { name: 'quick-start.mp4' }, vtt: { name: 'quick-start.vtt' }, jpg: { name: 'quick-start.jpg' } } },
  { page: 'ci', files: { mp4: { name: 'ci.mp4' }, vtt: { name: 'ci.vtt' }, jpg: { name: 'ci.jpg' } } },
];

const TUTORIAL = `<section id="tutorial" aria-labelledby="tutorial-heading"><div class="chapters">${CHAPTERS.map((chapter) => card(chapter.page)).join('')}</div></section>`;

function tutorialOf(index: string, chapters: unknown[], present: string[]): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'lawcheck-tutorial-'));
  try {
    for (const folder of ['film', 'toolbox/lawcheck/film']) {
      mkdirSync(join(dir, folder), { recursive: true });
      for (const name of present) writeFileSync(join(dir, folder, name), 'x');
    }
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
  assert.deepEqual(tutorialOf('<main></main>', CHAPTERS, files), ['index.html has 0 sections with the id tutorial, not one', 'the tutorial shows the chapters [], and film/published.json lists [quick-start, ci]', 'the card of the chapter quick-start has no link to its page', 'the card of the chapter quick-start does not show /toolbox/lawcheck/film/quick-start.jpg', 'the card of the chapter ci has no link to its page', 'the card of the chapter ci does not show /toolbox/lawcheck/film/ci.jpg']);
  assert.deepEqual(tutorialOf(`<section id="tutorial">${card('ci')}${card('quick-start')}</section>`, CHAPTERS, files), ['the tutorial shows the chapters [ci, quick-start], and film/published.json lists [quick-start, ci]']);
  assert.deepEqual(tutorialOf(TUTORIAL, CHAPTERS, files.filter((name) => name !== 'ci.mp4')), ['film/ci.mp4 of the chapter ci is missing', 'toolbox/lawcheck/film/ci.mp4 of the chapter ci is missing']);
  assert.deepEqual(tutorialOf(TUTORIAL.replace('href="https://docs.lawcheck.dev/ci.html"', 'href="https://docs.lawcheck.dev/index.html"'), CHAPTERS, files), ['the card of the chapter ci has no link to its page']);
  assert.deepEqual(tutorialOf(TUTORIAL.replace('src="/toolbox/lawcheck/film/ci.jpg"', 'src="/toolbox/lawcheck/film/quick-start.jpg"'), CHAPTERS, files), ['the card of the chapter ci does not show /toolbox/lawcheck/film/ci.jpg']);
  assert.deepEqual(tutorialOf(TUTORIAL.replace('<img alt="" loading="lazy" src="/toolbox/lawcheck/film/ci.jpg"', '<img alt="" src="/toolbox/lawcheck/film/ci.jpg"'), CHAPTERS, files), ['the still of the chapter ci loads before it is scrolled to']);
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
