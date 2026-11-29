import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { deflateSync } from 'node:zlib';
import { parse } from 'yaml';
import { git, inTemp, lawcheck, newRepository, write } from '../acceptance/helpers.ts';
import { ROOT } from '../harness/sets.ts';
import { ALLOWED_NAMES } from './allowed-names.ts';
import { graphProblems, heroProblems, llmsProblems, phoneProblems, problems, tutorialProblems } from '../../site/landing/check.mjs';
import { byline, copyOf as landingCopy, facts, llms, panes } from '../../site/landing/facts.ts';
import { hero } from '../../site/landing/hero/hero.mjs';
import { articleProblems, problems as docsCardProblems, llmsProblems as docsLlmsProblems } from '../../site/check-docs-card.mjs';
import { CARD, cardHead, cardProblems, pngProblems, twitterHead, twitterProblems } from '../../site/theme/card.mjs';
import { AUTHOR, authorProblems, copyIcons, icoOf, iconFileProblems, iconHead, iconLinkProblems, pngOf } from '../../site/theme/seo.mjs';
import { CATEGORY, FINDING, og } from '../../site/theme/og.mjs';
import { Fragments, isAhead } from '../../site/landing/fragments.ts';

const ALLOWED = new Set(Object.values(ALLOWED_NAMES).flat());
const TAKEN = ['governance', 'trust', 'control', 'confidence', 'AI-native', 'guardrails'];
// Codex's screen /hooks asks the user to trust the hooks of a plugin, so the landing page names that step in Codex's word.
const NAMED_STEPS = ['trust them in /hooks'];
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const pages = new Set((JSON.parse(read('docs/topics.json')) as Array<{ id: string }>).map((topic) => topic.id));

type Copy = { [key: string]: string | Copy };

function copyOf(text: string): { copy: Copy; body: string } {
  const front = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  assert.ok(front, 'index.md opens with front matter');
  return { copy: parse(front[1]!) as Copy, body: front[2]!.trim() };
}

function entries(copy: Copy, path = ''): Array<{ key: string; value: string }> {
  return Object.entries(copy).flatMap(([key, value]) => (typeof value === 'string' ? [{ key: `${path}${key}`, value }] : entries(value, `${path}${key}.`)));
}

function copyProblems(text: string): string[] {
  const out: string[] = [];
  if (/^\s*(```|~~~)/m.test(text)) out.push('a code block');
  const { copy, body } = copyOf(text);
  if (body !== '') out.push('text below the front matter, where the landing page does not read it');
  const all = entries(copy);
  for (const { key, value } of all) {
    if (key.endsWith('page')) {
      if (!pages.has(value)) out.push(`${key}: the page ${value} is not in docs/topics.json`);
      continue;
    }
    const said = NAMED_STEPS.reduce((text, step) => text.replaceAll(step, ' '), value);
    for (const word of TAKEN) if (new RegExp(`(?<![\\w-])${word}(?![\\w-])`, 'i').test(said)) out.push(`${key}: the word ${word}`);
    const prose = value.replace(/`([^`]+)`/g, (_, span: string) => {
      const first = span.trim().split(/\s+/)[0]!;
      if (!ALLOWED.has(first)) out.push(`${key}: the name ${first}`);
      return ' ';
    });
    for (const match of prose.replace(/\b[\w.-]+\.(?:dev|com)\b/g, ' ').matchAll(/(?<![A-Za-z0-9_])[A-Z][A-Za-z0-9]*/g)) if (!ALLOWED.has(match[0])) out.push(`${key}: the name ${match[0]}`);
  }
  return out;
}

test('test 780: the sentences of the landing page in site/landing/index.md hold no code block, none of the six taken words, only names of the allow-list of README.md and docs/, and link only to pages of docs/topics.json', () => {
  assert.deepEqual(copyProblems(read('site/landing/index.md')), []);
});

test('test 780: control, a code block, text below the front matter, a taken word, a name outside the allow-list and a page that docs/topics.json does not name are each caught, and Codex\'s step of trusting the hooks in /hooks is no taken word', () => {
  const planted = ['---', 'h1: Guardrails for Acme agents', 'link: { text: More, page: pricing }', 'note: run `zork` now', 'why: you can trust the plugin, and Codex asks you to trust them in /hooks', '---', ''].join('\n');
  assert.deepEqual(copyProblems(planted), ['h1: the word guardrails', 'h1: the name Guardrails', 'h1: the name Acme', 'link.page: the page pricing is not in docs/topics.json', 'note: the name zork', 'why: the word trust']);
  assert.deepEqual(copyProblems(['---', 'h1: Lawcheck', '---', '', '```text', 'x', '```', ''].join('\n')), ['a code block', 'text below the front matter, where the landing page does not read it']);
});

const png = (width: number, height: number, bytes = 1000): Buffer => {
  const file = Buffer.alloc(bytes);
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(file);
  file.writeUInt32BE(width, 16);
  file.writeUInt32BE(height, 20);
  return file;
};

const cardTags = (): string => cardHead().map(([, attributes]) => `<meta ${Object.entries(attributes as Record<string, string>).map(([key, value]) => `${key}="${value.replace(/"/g, '&quot;')}"`).join(' ')}>`).join('');

const GOOD: Record<string, string | Buffer> = {
  'index.html': [
    '<title>Lawcheck: architecture and rule checks for coding agents</title>',
    '<meta name="description" content="Lawcheck checks your code against the architecture and rules you write down, and tells your coding agent which line breaks which rule.">',
    '<link rel="canonical" href="https://lawcheck.dev/">',
    '<meta property="og:type" content="website"><meta property="og:site_name" content="Lawcheck"><meta property="og:title" content="Lawcheck"><meta property="og:description" content="x"><meta property="og:url" content="https://lawcheck.dev/">',
    cardTags(),
    '<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite"},{"@type":"SoftwareApplication","softwareVersion":"1.2.3"}]}</script>',
    '<section class="hero" aria-label="What Lawcheck does"><button class="ctl" type="button" data-hero="pause">Pause</button><div class="scene" data-hero="scene"></div></section>',
    '<h1>Lawcheck checks your coding agent\'s edits against the architecture rules you write down.</h1><span class="version">1.2.3</span>',
  ].join('\n'),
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
  assert.deepEqual(built({ ...GOOD, '404.html': '<h1>x</h1><script type="module" src="/app.js"></script>' }), ['404.html has no link to /', '404.html loads the app, which would replace its text']);
  assert.deepEqual(built({ ...GOOD, 'vercel.json': '{' }), ['vercel.json is missing or does not parse']);
  assert.deepEqual(built({ ...GOOD, 'index.html': index.replace(/<meta name="twitter:card"[^>]*>/, '') }), ['index.html: twitter:card is [], not summary_large_image once']);
  assert.deepEqual(built({ ...GOOD, 'og.png': png(1200, 600) }), ['og.png is 1200 by 600, not 1200 by 630']);
  assert.deepEqual(built({ 'index.html': index }), ['og.png is missing', '404.html is missing', 'robots.txt does not name the sitemap', 'sitemap.xml does not hold https://lawcheck.dev/', 'vercel.json is missing or does not parse']);
});

const CHAPTERS = [
  { page: 'quick-start', files: { mp4: { name: 'quick-start.mp4' }, vtt: { name: 'quick-start.vtt' }, jpg: { name: 'quick-start.jpg' } } },
  { page: 'ci', files: { mp4: { name: 'ci.mp4' }, vtt: { name: 'ci.vtt' }, jpg: { name: 'ci.jpg' } } },
];
const card = (page: string): string => `<a id="tutorial-${page}" class="chapter" href="https://docs.lawcheck.dev/${page}.html"><img alt="" loading="lazy" src="/film/${page}.jpg" width="1920" height="1080"><span>Title</span><small>Chapter 1</small></a>`;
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

const HERO = '<section class="hero" aria-label="What Lawcheck does"><header class="site"><button class="ctl" type="button" data-hero="pause" aria-label="Pause the animation">❚❚</button></header><div class="stage"><div class="scene" data-hero="scene"></div></div></section>';

test('test 1350: the check of the built landing page wants the hero to be the animation the page draws, with its scene and a button that pauses it, and no font from Google in the page or its stylesheets (control)', () => {
  assert.deepEqual(heroProblems(HERO, ['body{font-family:Inter}']), []);
  assert.deepEqual(heroProblems('<main></main>', []), ['index.html has no section with the class hero']);
  assert.deepEqual(heroProblems(HERO.replace(' data-hero="scene"', ''), []), ['the hero has no scene']);
  assert.deepEqual(heroProblems(HERO.replace(/<button[^>]*>❚❚<\/button>/, ''), []), ['the hero has no button that pauses it']);
  assert.deepEqual(heroProblems(HERO.replace('<div class="stage">', '<iframe src="hero.html"></iframe><div class="stage">'), []), ['the hero plays a video or a frame, not the animation']);
  assert.deepEqual(heroProblems(`<link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet">${HERO}`, []), ['the page loads a font from Google']);
  assert.deepEqual(heroProblems(HERO, ["@import url('https://fonts.googleapis.com/css2?family=Inter');", "src:url(https://fonts.gstatic.com/x.woff2)"]), ['the page loads a font from Google']);
});

test('test 1509: the panes of the law, the rule and the finding light, for each error of the finding, the lines of the law and of the rule it breaks, and a block that lacks such a line stops the build (control)', () => {
  const law = ['types:', '  core:', '    may_use: [core]', '    rules: [no-clock]', 'rules:', '  no-clock:', '    why: The core takes the time as an argument.'];
  const rule = ['export function check({ files: [file] }) {', '  if (/new Date/.test(file.text)) return [{ line: 1, message: \'reads the clock\' }];', '  findings.push(x);', '}'];
  const finding = ['$ lawcheck check a.ts', 'a.ts:1  error[forbidden-use]  core may not use api', '  why:  a reason', 'a.ts:4  error[no-clock]  reads the clock', 'next: fix a.ts:1'];
  const shown = panes(law, rule, finding);
  assert.deepEqual(shown.links, { 'forbidden-use': { law: [2], rule: [] }, 'no-clock': { law: [5, 6, 3], rule: [1, 2] } });
  assert.deepEqual(shown.finding.map((line) => line.link), ['', 'forbidden-use', 'forbidden-use', 'no-clock', '']);
  assert.equal(shown.first, 'forbidden-use');
  assert.equal(shown.finding[1]!.html, 'a.ts:1  <span class="f">error[forbidden-use]</span>  core may not use api');
  assert.throws(() => panes(law.filter((line) => !line.includes('may_use')), rule, finding), { message: 'site/landing: the block of README.md has no line may_use, which the finding lights' });
  assert.throws(() => panes(law, rule.slice(0, 1), finding), { message: 'site/landing: the block of README.md has no line that finds, which the finding lights' });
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

test('test 1510: every finding the hero shows is a line that lawcheck check --base main prints on the sample site/landing/hero/README.md describes, that README lists the same findings, the fix the hero shows passes with the line of the passing pull request, and docs/ci.md shows that line', async () => {
  const shown = heroOutput();
  const findings = shown.filter((line) => /^\S+:\d+  error\[[\w-]+\]  /.test(line));
  const passes = shown.filter((line) => line.startsWith('lawcheck: PASS'));
  assert.equal(findings.length + passes.length, shown.length, `the hero shows only findings and passing lines as output: ${shown.join(' | ')}`);
  assert.equal(findings.length, 2, `the hero shows its two findings: ${shown.join(' | ')}`);
  const fragments = new Fragments(ROOT);
  assert.deepEqual(findings.toSorted(), fragments.code('site/landing/hero/README.md', 'Output of Lawcheck', 'src/core/').code.split('\n').toSorted(), 'site/landing/hero/README.md lists each finding the hero shows');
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
      '.lawcheck/law.yaml': `${fragments.code('README.md', 'A law, a rule and a finding', 'lawcheck: ').code}\n`,
      '.lawcheck/rules/no-clock.mjs': `${fragments.code('README.md', 'A law, a rule and a finding', 'export function check').code}\n`,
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

test('test 782: the landing page finds a paragraph, a sentence and a code block by its heading and its opening words, so one that is gone or one that starts like another stops the build, as a missing heading or table row does (control)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lawcheck-fragments-'));
  try {
    const page = ['# Tool', '', 'It checks files. It needs Node 24.', '', 'The law is a file.', '', '```text', '$ tool check', '```', '', '| Case | Use |', '|---|---|', '| one language | a linter |', ''];
    writeFileSync(join(dir, 'a.md'), page.join('\n'));
    writeFileSync(join(dir, 'b.md'), page.filter((line) => line !== 'The law is a file.').join('\n').replace('It checks files. ', '').replace('$ tool check', 'tool help'));
    writeFileSync(join(dir, 'c.md'), page.join('\n').replace('It needs Node 24.', 'It checks git.'));
    const fragments = new Fragments(dir);
    assert.equal(fragments.sentence('a.md', 'Tool', 'It needs'), 'It needs Node 24.');
    assert.equal(fragments.paragraph('a.md', 'Tool', 'The law'), 'The law is a file.');
    assert.deepEqual(fragments.code('a.md', 'Tool', '$ tool'), { lang: 'text', code: '$ tool check' });
    assert.deepEqual(fragments.rows('a.md', 'Tool', 1, ['one language']), [['Case', 'Use'], ['one language', 'a linter']]);
    assert.throws(() => fragments.sentence('b.md', 'Tool', 'It checks'), { message: 'site/landing: b.md has 0 sentences under "Tool" that start with "It checks", and the landing page pulls exactly one' });
    assert.throws(() => fragments.paragraph('b.md', 'Tool', 'The law'), { message: 'site/landing: b.md has 0 paragraphs under "Tool" that start with "The law", and the landing page pulls exactly one' });
    assert.throws(() => fragments.code('b.md', 'Tool', '$ tool'), { message: 'site/landing: b.md has 0 code blocks under "Tool" that start with "$ tool", and the landing page pulls exactly one' });
    assert.throws(() => fragments.sentence('c.md', 'Tool', 'It checks'), { message: 'site/landing: c.md has 2 sentences under "Tool" that start with "It checks", and the landing page pulls exactly one' });
    assert.throws(() => fragments.paragraph('a.md', 'Limits', 'The law'), { message: 'site/landing: a.md has 0 headings "Limits", and the landing page pulls from exactly one' });
    assert.throws(() => fragments.rows('a.md', 'Tool', 1, ['two languages']), { message: 'site/landing: table 1 under "Tool" of a.md has no row "two languages"' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('test 891: the card of the landing page and of the documentation is a PNG of 1200 by 630 pixels under 300 KB that the pages name by its full address with its text, and each fault planted in the file or in a page is named (control)', () => {
  const card = readFileSync(join(ROOT, 'site/landing/public/og.png'));
  assert.deepEqual(pngProblems(card), []);
  assert.equal(CARD.url, 'https://lawcheck.dev/og.png');
  const tags = cardTags();
  assert.deepEqual(cardProblems(tags, 'p'), []);
  assert.deepEqual(pngProblems(png(1200, 630)), []);
  assert.deepEqual(pngProblems(png(1200, 600)), ['og.png is 1200 by 600, not 1200 by 630']);
  assert.deepEqual(pngProblems(png(1200, 630, 300 * 1024)), ['og.png has 307200 bytes, not under 307200']);
  assert.deepEqual(pngProblems(Buffer.from('GIF89a and more')), ['og.png is not a PNG file']);
  assert.deepEqual(cardProblems(tags.replace('https://lawcheck.dev/og.png', '/og.png'), 'p'), [`p: og:image is ["/og.png"], not "https://lawcheck.dev/og.png" once`]);
  assert.deepEqual(cardProblems(tags.replace(/<meta property="og:image:alt"[^>]*>/, ''), 'p'), [`p: og:image:alt is [], not ${JSON.stringify(CARD.alt)} once`]);
  assert.deepEqual(cardProblems(tags.replace('summary_large_image', 'summary'), 'p'), ['p: twitter:card is ["summary"], not summary_large_image once']);
  assert.deepEqual(cardProblems(tags + tags, 'p').length, 6);
});

test('test 891: the check of the built documentation names a page without the card tags, and the finding on the card is a line that README.md shows', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lawcheck-docs-card-'));
  try {
    writeFileSync(join(dir, 'install.html'), `<meta property="og:url" content="https://docs.lawcheck.dev/install.html">${cardTags()}`);
    writeFileSync(join(dir, 'concepts.html'), '<meta property="og:url" content="https://docs.lawcheck.dev/concepts.html">');
    writeFileSync(join(dir, '404.html'), '<h1>x</h1>');
    const found = docsCardProblems(dir, join(ROOT, 'site/landing/public/og.png'));
    assert.equal(found.length, 6);
    assert.ok(found.every((line) => line.startsWith('concepts.html: ')));
    assert.deepEqual(docsCardProblems(dir, join(ROOT, 'brand/mark.svg')).slice(0, 1), ['og.png is not a PNG file']);
    for (const name of ['install.html', 'concepts.html']) rmSync(join(dir, name));
    assert.deepEqual(docsCardProblems(dir, join(ROOT, 'site/landing/public/og.png')), [`${dir} has no page with an og:url`]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.ok(read('README.md').includes(`${FINDING.place}  ${FINDING.code}  ${FINDING.text}`), 'the finding of the card is a line of README.md');
  const html = og(JSON.parse(read('brand/tokens.json')), { interFont: '/a.woff2', monoFont: '/b.woff2', markFile: join(ROOT, 'brand/mark.svg') });
  for (const text of [CATEGORY, FINDING.place, FINDING.code, FINDING.text]) assert.ok(html.includes(text), text);
});

const SHEET = [
  '.pair{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:32px}',
  '.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}',
  '@media(max-width:860px){.pair{grid-template-columns:minmax(0,1fr)}.cards{grid-template-columns:minmax(0,1fr)}}',
  '@media(max-width:400px){.bar-inner{gap:8px}}',
  '@font-face{font-family:x;src:url(a.woff2)}',
].join('\n');

function sheetProblems(css: string | null): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'lawcheck-phone-'));
  try {
    if (css !== null) {
      mkdirSync(join(dir, 'assets'));
      writeFileSync(join(dir, 'assets', 'style.css'), css);
    }
    return phoneProblems(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('test 892: the check of the built landing page passes a stylesheet that stacks its grids below 860 px, and names a grid that keeps two columns at 320, 360 and 390 px, a stylesheet that is missing, and a media query that does not reach a phone (control)', () => {
  assert.deepEqual(sheetProblems(SHEET), []);
  const broken = SHEET.replace('.pair{grid-template-columns:minmax(0,1fr)}', '.pair,.terminal pre{white-space:pre-wrap}');
  assert.deepEqual(sheetProblems(broken), [320, 360, 390].map((width) => `at ${width} px .pair keeps 2 columns (minmax(0,5fr) minmax(0,7fr)), so its blocks stand side by side on a phone`));
  assert.deepEqual(sheetProblems(SHEET.replace('max-width:860px', 'max-width:300px')), [320, 360, 390].flatMap((width) => [`at ${width} px .pair keeps 2 columns (minmax(0,5fr) minmax(0,7fr)), so its blocks stand side by side on a phone`, `at ${width} px .cards keeps 3 columns (repeat(3,minmax(0,1fr))), so its blocks stand side by side on a phone`]));
  assert.deepEqual(sheetProblems(SHEET.replace('max-width:860px', 'min-width:861px')), sheetProblems(SHEET.replace('max-width:860px', 'max-width:300px')));
  assert.deepEqual(sheetProblems(null), ['assets has no stylesheet']);
});

test('test 1009: the finding on the card and in its alt text is the whole line that README.md shows, and the alt text says it is the first line of a finding (issue 244)', () => {
  const line = `${FINDING.place}  ${FINDING.code}  ${FINDING.text}`;
  assert.ok(read('README.md').split('\n').includes(line), 'a whole line of README.md');
  assert.ok(CARD.alt.includes(`${FINDING.place} ${FINDING.code}, ${FINDING.text}.`), 'the alt text holds the line to its end');
  assert.ok(CARD.alt.includes('the first line of one finding'), 'the alt text says that more of the finding follows');
});

test('test 1007: the landing page says its build is ahead of its release while CHANGELOG.md holds text under Unreleased, and says nothing when that section is empty or gone (control)', () => {
  assert.equal(isAhead(['# Changelog', '', '## [Unreleased]', '', 'A new flag.', '', '## [1.2.3] - 2026-01-01', '', 'Old text.'].join('\n')), true);
  assert.equal(isAhead(['# Changelog', '', '## [Unreleased]', '', '## [1.2.3] - 2026-01-01', '', 'Old text.'].join('\n')), false);
  assert.equal(isAhead(['# Changelog', '', '## [Unreleased]', ''].join('\n')), false);
  assert.equal(isAhead(['# Changelog', '', '## [1.2.3] - 2026-01-01', '', 'Old text.'].join('\n')), false);
  assert.equal(isAhead('## [Unreleased]\nA new flag.'), true);
});

test('test 1140: the redirect file of the landing sends /docs, /docs/ and /docs/<page> of every page of docs/topics.json, with and without .html, in one permanent redirect to the same page of the documentation host', () => {
  const file = JSON.parse(read('site/landing/public/vercel.json')) as { redirects: Array<{ source: string; destination: string; permanent: boolean }> };
  const land = (path: string): string | undefined => {
    for (const redirect of file.redirects) {
      const named = redirect.source.match(/^\/:page\((.*)\)(\.html)?$|^\/docs\/:page\((.*)\)(\.html)?$/);
      const body = named ? `/${redirect.source.startsWith('/docs/') ? 'docs/' : ''}(?<page>${named[1] ?? named[3]})${named[2] ?? named[4] ?? ''.replace('.', '\\.')}` : redirect.source;
      const match = new RegExp(`^${body.replace(/\.html$/, '\\.html')}$`).exec(path);
      if (match) {
        assert.equal(redirect.permanent, true);
        return redirect.destination.replace(':page', match.groups?.page ?? '');
      }
    }
    return undefined;
  };
  assert.equal(land('/docs'), 'https://docs.lawcheck.dev/');
  assert.equal(land('/docs/'), 'https://docs.lawcheck.dev/');
  for (const page of pages) {
    const target = page === 'index' ? 'https://docs.lawcheck.dev/' : `https://docs.lawcheck.dev/${page}.html`;
    assert.equal(land(`/docs/${page}`), target, page);
    assert.equal(land(`/docs/${page}.html`), target, `${page}.html`);
  }
  assert.equal(land('/docs/unknown-page'), undefined);
  for (const redirect of file.redirects) {
    const listed = /\(([a-z0-9|-]+)\)/.exec(redirect.source)?.[1];
    if (listed) assert.deepEqual(listed.split('|'), [...pages].filter((id) => id !== 'index'), redirect.source);
  }
});

test('test 1426: the first contact opens with one sentence: README.md, docs/index.md, the h1 of the landing page and package.json start with it, and README.md, docs/index.md and the landing page each show a law with may_use and a script rule, the rule file, and a finding of each', () => {
  const opener = "Write your architecture rules once, and stop reading your agent's code to enforce them.";
  const fragments = new Fragments(ROOT);
  assert.equal(fragments.sentence('README.md', 'Lawcheck', 'Write your architecture rules'), opener);
  assert.ok(read('docs/index.md').startsWith(`# Lawcheck\n\n${opener} `), 'docs/index.md opens with the sentence');
  assert.ok(read('site/landing/facts.ts').includes("lead: readme(fragments.sentence('README.md', 'Lawcheck', 'Write your architecture rules'))"), 'the h1 of the landing page is the sentence of README.md');
  assert.ok(read('site/landing/Landing.vue').includes('<h1 class="lead" v-html="data.lead" />'));
  assert.ok((JSON.parse(read('package.json')) as { description: string }).description.startsWith(opener), 'package.json opens with the sentence');
  const shown = [
    { page: 'README.md', law: ['A law, a rule and a finding', 'lawcheck: 0.1.0'], rule: ['A law, a rule and a finding', 'export function check'], finding: ['A law, a rule and a finding', '$ lawcheck check'] },
    { page: 'docs/index.md', law: ['A rule and a finding', 'lawcheck: 0.1.0'], rule: ['A rule and a finding', 'export function check'], finding: ['A rule and a finding', 'lawcheck: FAIL'] },
  ];
  for (const { page, law, rule, finding } of shown) {
    const written = parse(fragments.code(page, law[0]!, law[1]!).code) as { rules: Record<string, unknown>; types: Record<string, { may_use?: string[]; rules?: string[] }> };
    const ruled = Object.values(written.types).find((type) => type.may_use !== undefined && type.rules !== undefined);
    assert.ok(ruled, `${page}: one type of the law has may_use and rules`);
    const id = ruled.rules![0]!;
    assert.ok(id in written.rules, `${page}: the law names ${id}`);
    assert.match(fragments.code(page, rule[0]!, rule[1]!).code, /^export function check\(/);
    const output = fragments.code(page, finding[0]!, finding[1]!).code;
    assert.match(output, /  error\[forbidden-use\]  /, `${page}: a finding of may_use`);
    assert.ok(output.includes(`  error[${id}]  `), `${page}: a finding of ${id}`);
  }
  const landing = read('site/landing/Landing.vue');
  for (const pane of ['panes.law', 'panes.rule', 'panes.finding']) assert.ok(landing.includes(` in ${pane}"`), `the landing page shows ${pane}`);
  const facts = read('site/landing/facts.ts');
  for (const start of ['lawcheck: ', 'export function check', '$ lawcheck check']) assert.ok(facts.includes(`lines('A law, a rule and a finding', '${start}')`), `the landing page takes the block of README.md that starts with ${start}`);
});

const tagsOf = (head: unknown[]): string =>
  (head as Array<[string, Record<string, string>, string?]>)
    .map(([tag, attributes, body]) => `<${tag} ${Object.entries(attributes).map(([key, value]) => `${key}="${value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`).join(' ')}>${tag === 'script' ? `${body ?? ''}</script>` : ''}`)
    .join('\n');

function pngFile(width: number, height: number, pixels: Buffer): Buffer {
  const chunk = (name: string, body: Buffer): Buffer => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(body.length);
    return Buffer.concat([length, Buffer.from(name, 'latin1'), body, Buffer.alloc(4)]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const rows = Array.from({ length: height }, (_, y) => Buffer.concat([Buffer.from([0]), pixels.subarray(y * width * 4, (y + 1) * width * 4)]));
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

function icoFile(images: Buffer[]): Buffer {
  const head = Buffer.alloc(6);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map((image) => {
    const entry = Buffer.alloc(16);
    const size = pngOf(image)!.width;
    entry.set([size, size], 0);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(image.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += image.length;
    return entry;
  });
  return Buffer.concat([head, ...entries, ...images]);
}

function iconsWith(change: (dir: string) => void): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'lawcheck-icons-'));
  try {
    copyIcons(dir);
    change(dir);
    return iconFileProblems(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('test 1511: both sites serve favicon.ico at 16, 32 and 48 px, a PNG icon of 192 px and an opaque apple-touch-icon of 180 px beside the SVG, drawn from brand/icon.svg, and every page links the four; each fault planted in a file or a link is named (control)', () => {
  assert.deepEqual(iconsWith(() => {}), []);
  const icons = join(ROOT, 'site', 'theme', 'icons');
  const apple = pngOf(readFileSync(join(icons, 'apple-touch-icon.png')))!;
  const large = pngOf(readFileSync(join(icons, 'icon-192.png')))!;
  const small = icoOf(readFileSync(join(icons, 'favicon.ico')))!;
  assert.deepEqual(small.map((entry) => entry.width), [16, 32, 48]);

  const holed = Buffer.from(apple.pixels!);
  holed[3] = 0;
  assert.deepEqual(iconsWith((dir) => writeFileSync(join(dir, 'apple-touch-icon.png'), pngFile(180, 180, holed))), ['apple-touch-icon.png has 1 pixels that are not opaque']);
  const filled = Buffer.from(large.pixels!);
  filled.set([11, 11, 13, 255], 0);
  assert.deepEqual(iconsWith((dir) => writeFileSync(join(dir, 'icon-192.png'), pngFile(192, 192, filled))), ['icon-192.png fills the corner that the rounded square of brand/icon.svg leaves clear']);
  const red = Buffer.alloc(192 * 192 * 4);
  for (let at = 0; at < 192 * 192; at++) red.set([220, 30, 30, 255], at * 4);
  assert.ok(iconsWith((dir) => writeFileSync(join(dir, 'icon-192.png'), pngFile(192, 192, red))).includes(`icon-192.png has ${192 * 192} pixels in colors that brand/icon.svg does not draw`));
  const empty = Buffer.alloc(192 * 192 * 4);
  for (let at = 1; at < 192 * 192; at++) empty.set([11, 11, 13, 255], at * 4);
  assert.deepEqual(iconsWith((dir) => writeFileSync(join(dir, 'icon-192.png'), pngFile(192, 192, empty))), ['icon-192.png is 0% tree, not 11 to 15% as brand/icon.svg draws it']);
  assert.deepEqual(iconsWith((dir) => writeFileSync(join(dir, 'apple-touch-icon.png'), readFileSync(join(icons, 'icon-192.png')))), ['apple-touch-icon.png is 192 by 192, not 180 by 180']);
  assert.deepEqual(iconsWith((dir) => writeFileSync(join(dir, 'favicon.ico'), icoFile(small.slice(0, 2).map((entry) => entry.image)))), ['favicon.ico holds the sizes [16, 32], not [16, 32, 48]']);
  assert.deepEqual(iconsWith((dir) => writeFileSync(join(dir, 'favicon.ico'), readFileSync(join(icons, 'icon-192.png')))), ['favicon.ico is not an icon file']);
  assert.deepEqual(iconsWith((dir) => writeFileSync(join(dir, 'icon.svg'), '<svg/>')), ['icon.svg is not brand/icon.svg']);
  assert.deepEqual(iconsWith((dir) => rmSync(join(dir, 'icon-192.png'))), ['icon-192.png is missing']);

  const head = tagsOf(iconHead());
  assert.deepEqual(iconLinkProblems(head, 'p'), []);
  assert.deepEqual(iconLinkProblems(head.replace(/<link rel="apple-touch-icon"[^>]*>/, ''), 'p'), ['p: the icon /apple-touch-icon.png is not linked once as {"rel":"apple-touch-icon","sizes":"180x180","href":"/apple-touch-icon.png"}']);
  assert.deepEqual(iconLinkProblems(head.replace('sizes="16x16 32x32 48x48"', 'sizes="16x16"'), 'p'), ['p: the icon /favicon.ico is not linked once as {"rel":"icon","href":"/favicon.ico","sizes":"16x16 32x32 48x48"}']);
  assert.equal(iconLinkProblems(head + head, 'p').length, 4);
  for (const config of ['site/landing/.vitepress/config.ts', 'site/.vitepress/config.ts']) {
    assert.ok(read(config).includes('    ...iconHead(),\n'), `${config} links the icons from every page`);
    assert.ok(read(config).includes('    copyIcons(site.outDir);\n'), `${config} serves the icons`);
  }
});

test('test 1512: llms.txt of the landing page says what Lawcheck is, how to install it, which agents it works with and links the documentation, GitHub and npm, in the words the page shows; that of the documentation lists every page with its title, address and description; each fault planted is named (control)', () => {
  const shown = facts();
  const text = llms(shown);
  assert.deepEqual(llmsProblems(text, shown), []);
  assert.ok(text.startsWith(`# Lawcheck\n\n> ${shown.head.description}\n`), text);
  assert.ok(text.includes('\n```\nnpm install --global lawcheck\n```\n'), text);
  for (const agent of ['Claude Code', 'Codex', 'Copilot CLI']) assert.ok(text.includes(`\n### ${agent}\n`), agent);
  for (const link of ['https://docs.lawcheck.dev/', 'https://github.com/krzysztofdudek/Lawcheck', 'https://www.npmjs.com/package/lawcheck']) assert.ok(text.includes(`](${link})\n`), link);
  assert.deepEqual(llmsProblems(text.replace(/\n- \[npm\][^\n]*/, ''), shown), ['llms.txt does not link npm at https://www.npmjs.com/package/lawcheck']);
  assert.deepEqual(llmsProblems(text.replace('### Codex\n', ''), shown), ['llms.txt does not name the agent Codex with its commands']);
  assert.deepEqual(llmsProblems(text.replace('npm install --global lawcheck', 'npm i lawcheck'), shown), ['llms.txt does not give the install command npm install --global lawcheck']);
  assert.deepEqual(llmsProblems(text.replace(`> ${shown.head.description}`, '> A tool.'), shown), ['llms.txt does not say what Lawcheck is in the description of the page']);
  assert.deepEqual(llmsProblems(null, shown), ['llms.txt is missing']);

  const pages = [
    { file: 'index.html', title: 'Lawcheck', url: 'https://docs.lawcheck.dev/', description: 'The documentation of Lawcheck.' },
    { file: 'install.html', title: 'Install', url: 'https://docs.lawcheck.dev/install.html', description: 'Lawcheck is one program.' },
  ];
  const docs = ['# Lawcheck documentation', '', '## Start', '', ...pages.map((page) => `- [${page.title}](${page.url}): ${page.description}`), ''].join('\n');
  assert.deepEqual(docsLlmsProblems(docs, pages), []);
  assert.deepEqual(docsLlmsProblems(docs.replace('one program', 'a program'), pages), ['llms.txt does not list install.html with its title, address and description']);
  assert.deepEqual(docsLlmsProblems(docs.replace('install.html)', 'install)'), pages), ['llms.txt does not list install.html with its title, address and description']);
  assert.deepEqual(docsLlmsProblems(null, pages), ['llms.txt is missing']);
});

const PERSON = { '@type': 'Person', '@id': 'https://chrisdudek.com/#person', name: 'Krzysztof Dudek', url: 'https://chrisdudek.com', sameAs: ['https://github.com/krzysztofdudek'] };
const ld = (graph: unknown[]): string => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })}</script>`;

test('test 1513: the JSON-LD of the landing page names the WebSite and the SoftwareApplication by their ids, the tool part of the site with an image, and its author the Person of chrisdudek.com; each page of the documentation names its WebSite and a TechArticle about the tool by the same author; each fault planted is named (control)', () => {
  assert.deepEqual(AUTHOR, PERSON);
  const website = { '@type': 'WebSite', '@id': 'https://lawcheck.dev/#website' };
  const application = { '@type': 'SoftwareApplication', '@id': 'https://lawcheck.dev/#software', isPartOf: { '@id': 'https://lawcheck.dev/#website' }, image: 'https://lawcheck.dev/og.png', author: PERSON };
  assert.deepEqual(graphProblems(ld([website, application])), []);
  assert.deepEqual(graphProblems(ld([{ ...website, '@id': undefined }, { ...application, isPartOf: undefined }])), ['the WebSite of the JSON-LD has the @id undefined, not https://lawcheck.dev/#website', 'the SoftwareApplication of the JSON-LD is not part of the WebSite']);
  assert.deepEqual(graphProblems(ld([website, { ...application, image: undefined, author: { ...PERSON, '@id': undefined, sameAs: [] } }])), ['the SoftwareApplication of the JSON-LD has no image', 'the SoftwareApplication of the JSON-LD: the author\'s @id is undefined, not "https://chrisdudek.com/#person"', 'the SoftwareApplication of the JSON-LD: the author\'s sameAs does not hold https://github.com/krzysztofdudek']);
  assert.deepEqual(graphProblems('<script type="application/ld+json">{</script>').length, 1);
  assert.deepEqual(graphProblems(''), ['index.html has 0 JSON-LD blocks, not one']);

  const docsSite = { '@type': 'WebSite', '@id': 'https://docs.lawcheck.dev/#website' };
  const article = { '@type': 'TechArticle', headline: 'Install', description: 'Lawcheck is one program.', url: 'https://docs.lawcheck.dev/install.html', inLanguage: 'en', isPartOf: { '@id': 'https://docs.lawcheck.dev/#website' }, about: { '@id': 'https://lawcheck.dev/#software' }, author: PERSON };
  const page = (graph: unknown[]): string => `<html lang="en"><head><meta name="description" content="Lawcheck is one program."><link rel="canonical" href="https://docs.lawcheck.dev/install.html"><meta property="og:title" content="Install | Lawcheck docs">${ld(graph)}</head></html>`;
  assert.deepEqual(articleProblems(page([docsSite, article]), 'install.html'), []);
  assert.deepEqual(articleProblems(page([docsSite, { ...article, headline: 'Setup', inLanguage: 'pl' }]), 'install.html'), ['install.html: the TechArticle\'s headline is "Setup", not "Install"', 'install.html: the TechArticle\'s inLanguage is "pl", not "en"']);
  assert.deepEqual(articleProblems(page([{ ...docsSite, '@id': 'https://lawcheck.dev/#website' }, { ...article, about: { '@id': 'https://lawcheck.dev/' }, isPartOf: undefined }]), 'install.html'), ['install.html: the WebSite of the JSON-LD has the @id "https://lawcheck.dev/#website", not https://docs.lawcheck.dev/#website', 'install.html: the TechArticle is not part of the WebSite', 'install.html: the TechArticle is not about https://lawcheck.dev/#software']);
  assert.deepEqual(articleProblems(page([docsSite]), 'install.html'), ['install.html: the JSON-LD has no TechArticle']);
  assert.deepEqual(articleProblems(page([docsSite, { ...article, author: { ...PERSON, url: 'https://github.com/krzysztofdudek' } }]), 'install.html'), ['install.html: the TechArticle: the author\'s url is "https://github.com/krzysztofdudek", not "https://chrisdudek.com"']);
});

test('test 1514: the author\'s name in the footer of the landing page and of every page of the documentation is a link to chrisdudek.com, and the words around it stay as index.md writes them (control)', () => {
  const written = landingCopy().footer.author;
  const parts = byline(written);
  assert.equal(parts.before + parts.name + parts.after, written);
  assert.deepEqual({ name: parts.name, href: parts.href }, { name: 'Krzysztof Dudek', href: 'https://chrisdudek.com' });
  assert.throws(() => byline('Made by a friend'), { message: 'site/landing: footer.author of index.md does not name Krzysztof Dudek, the author of package.json, so the name cannot link to https://chrisdudek.com' });
  assert.ok(read('site/landing/Landing.vue').includes('{{ data.footer.author.before }}<a :href="data.footer.author.href">{{ data.footer.author.name }}</a>{{ data.footer.author.after }}'));
  assert.ok(read('site/.vitepress/config.ts').includes('copyright: `Copyright © 2026 <a href="${AUTHOR.url}">${AUTHOR.name}</a>`'));
  assert.deepEqual(authorProblems('<footer class="foot"><p>Made by <a href="https://chrisdudek.com">Krzysztof Dudek</a></p></footer>', 'p'), []);
  assert.deepEqual(authorProblems('<footer><p class="copyright" data-v-1>Copyright © 2026 <a href="https://chrisdudek.com" data-v-1>Krzysztof Dudek</a></p></footer>', 'p'), []);
  assert.deepEqual(authorProblems('<footer><p>Made by Krzysztof Dudek</p></footer>', 'p'), ['p: the name Krzysztof Dudek in the footer is not a link to https://chrisdudek.com']);
  assert.deepEqual(authorProblems('<p>Made by <a href="https://chrisdudek.com">Krzysztof Dudek</a></p>', 'p'), ['p: the page has no footer']);
  assert.deepEqual(authorProblems('<footer><a href="https://github.com/krzysztofdudek">Krzysztof Dudek</a></footer>', 'p'), ['p: the name Krzysztof Dudek in the footer is not a link to https://chrisdudek.com']);
});

test('test 1515: the X card of a page carries its own title, description, image and image text, each the same as its Open Graph value, and each one missing or different is named (control)', () => {
  const graph = '<meta property="og:title" content="Install | Lawcheck docs"><meta property="og:description" content="Lawcheck is one program.">';
  const tags = graph + tagsOf([...cardHead(), ...twitterHead('Install | Lawcheck docs', 'Lawcheck is one program.')]);
  assert.deepEqual(cardProblems(tags, 'p'), []);
  assert.deepEqual(twitterProblems(tags, 'p'), []);
  assert.deepEqual(twitterProblems(tags.replace(/<meta name="twitter:title"[^>]*>/, ''), 'p'), ['p: twitter:title is [], not once the og:title ["Install | Lawcheck docs"]']);
  assert.deepEqual(twitterProblems(tags.replace('name="twitter:description" content="Lawcheck is one program."', 'name="twitter:description" content="Other."'), 'p'), ['p: twitter:description is ["Other."], not once the og:description ["Lawcheck is one program."]']);
  assert.deepEqual(twitterProblems(tags.replace('name="twitter:image" content="https://lawcheck.dev/og.png"', 'name="twitter:image" content="/og.png"'), 'p'), ['p: twitter:image is ["/og.png"], not once the og:image ["https://lawcheck.dev/og.png"]']);
  assert.equal(twitterProblems(tags.replace(/<meta name="twitter:image:alt"[^>]*>/, ''), 'p').length, 1);
  assert.equal(twitterProblems(tags + tags, 'p').length, 4);
});
