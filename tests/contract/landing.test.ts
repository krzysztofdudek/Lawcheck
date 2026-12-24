import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { parse } from 'yaml';
import { git, inTemp, lawcheck, newRepository, write } from '../acceptance/helpers.ts';
import { ROOT } from '../harness/sets.ts';
import { ALLOWED_NAMES } from './allowed-names.ts';
import { heroProblems, problems, tutorialProblems } from '../../site/landing/check.mjs';
import { codeRows, panes } from '../../site/landing/facts.ts';
import { hero } from '../../site/landing/hero/hero.mjs';
import { Fragments } from '../../site/landing/fragments.ts';
import { type Copy, card, cardTags, entries, pages, png, read } from './landing-bench.ts';

const ALLOWED = new Set(Object.values(ALLOWED_NAMES).flat());

const TAKEN = ['governance', 'trust', 'control', 'confidence', 'AI-native', 'guardrails'];

// Codex's screen /hooks asks the user to trust the hooks of a plugin, so the landing page names that step in Codex's word.
const NAMED_STEPS = ['trust them in /hooks'];

function copyOf(text: string): { copy: Copy; body: string } {
  const front = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  assert.ok(front, 'index.md opens with front matter');
  return { copy: parse(front[1]!) as Copy, body: front[2]!.trim() };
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

test('test 2485: the labels beside the code of the landing page follow from the example: the comment, the string and the line that the finding names, and a block that lacks one of them stops the build (control)', () => {
  const code = ['// stripe.refunds.create() belongs to billing.', 'log("billing calls stripe.refunds.create()");', 'await stripe.refunds.create({ charge });'];
  const rule = ["if (file.text.slice(called.start, called.end) === 'stripe.refunds.create') {"];
  const finding = ['src/core/cancel.ts:3  error[no-refunds]  sends a refund'];
  const rows = codeRows(code, rule, finding, 'src/core/cancel.ts');
  assert.deepEqual(rows.map((row) => [row.mark, row.link]), [['comment', ''], ['string', ''], ['call', 'no-refunds']]);
  const lacks = (what: string) => ({ message: `site/landing: the block of README.md has no line ${what}, which the finding lights` });
  assert.throws(() => codeRows(code.slice(1), rule, finding, 'src/core/cancel.ts'), lacks('of a comment that names stripe.refunds.create'));
  assert.throws(() => codeRows([code[0]!, code[2]!], rule, finding, 'src/core/cancel.ts'), lacks('of a string that names stripe.refunds.create'));
  assert.throws(() => codeRows(code, rule, [], 'src/core/cancel.ts'), lacks('that calls stripe.refunds.create and that a finding names'));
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
      '.lawcheck/law.yaml': `${fragments.code('site/landing/hero/README.md', 'The law and the rule of the sample', 'lawcheck: ').code}\n`,
      '.lawcheck/rules/no-clock.mjs': `${fragments.code('site/landing/hero/README.md', 'The law and the rule of the sample', 'export function check').code}\n`,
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
