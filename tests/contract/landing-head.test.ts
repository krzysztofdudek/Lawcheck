import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { parse } from 'yaml';
import { ROOT } from '../harness/sets.ts';
import { graphProblems, llmsProblems } from '../../site/landing/check-data.mjs';
import { phoneProblems } from '../../site/landing/check.mjs';
import { site } from '../../site/landing/build.mjs';
import { facts } from '../../site/landing/facts.ts';
import { articleProblems, problems as docsCardProblems, llmsProblems as docsLlmsProblems } from '../../site/check-docs-card.mjs';
import { CARD, cardHead, cardProblems, pngProblems, twitterHead, twitterProblems } from '../../site/theme/card.mjs';
import { AUTHOR, authorProblems, copyIcons, icoOf, iconFileProblems, iconHead, iconLinkProblems, pngOf } from '../../site/theme/seo.mjs';
import { FINDING, HEADLINE, og } from '../../site/theme/og.mjs';
import { Fragments, isAhead } from '../../site/landing/fragments.ts';
import { plain } from '../../site/landing/words.mjs';
import { cardTags, pages, png, read } from './landing-bench.ts';

test('test 891: the card of the landing page and of the documentation is a PNG of 1200 by 630 pixels under 300 KB that the pages name by its full address with its text, and each fault planted in the file or in a page is named (control)', () => {
  const card = readFileSync(join(ROOT, 'site/landing/public/og.png'));
  assert.deepEqual(pngProblems(card), []);
  assert.equal(CARD.url, 'https://chrisdudek.com/toolbox/lawcheck/og.png');
  const tags = cardTags();
  assert.deepEqual(cardProblems(tags, 'p'), []);
  assert.deepEqual(pngProblems(png(1200, 630)), []);
  assert.deepEqual(pngProblems(png(1200, 600)), ['og.png is 1200 by 600, not 1200 by 630']);
  assert.deepEqual(pngProblems(png(1200, 630, 300 * 1024)), ['og.png has 307200 bytes, not under 307200']);
  assert.deepEqual(pngProblems(Buffer.from('GIF89a and more')), ['og.png is not a PNG file']);
  assert.deepEqual(cardProblems(tags.replace('https://chrisdudek.com/toolbox/lawcheck/og.png', '/og.png'), 'p'), [`p: og:image is ["/og.png"], not "https://chrisdudek.com/toolbox/lawcheck/og.png" once`]);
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
  const html = og(JSON.parse(read('brand/tokens.json')), { headFont: '/a.woff2', monoFont: '/b.woff2', markFile: join(ROOT, 'brand/mark.svg') });
  for (const text of [FINDING.place, FINDING.code, FINDING.text]) assert.ok(html.includes(text), text);
  const headline = /<div class="head">([\s\S]*?)<\/div>/.exec(html)![1]!.replace('<span class="may">may</span>', '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.equal(headline.trim(), HEADLINE.join(' '));
  const picture = /^<picture><source media="\(max-width: 600px\)" srcset="https:\/\/chrisdudek\.com\/toolbox\/lawcheck\/story-tall\.png"><img src="https:\/\/chrisdudek\.com\/toolbox\/lawcheck\/story\.png" alt="([^"]*)"><\/picture>$/m.exec(read('README.md'))![1]!;
  const size = (name: string): number[] => {
    const file = readFileSync(join(ROOT, 'site/landing/public', name));
    assert.equal(file.subarray(1, 4).toString(), 'PNG', name);
    assert.ok(file.length < 250 * 1024, `${name} is under 250 KB`);
    return [file.readUInt32BE(16), file.readUInt32BE(20)];
  };
  assert.deepEqual(size('story.png'), [2560, 960]);
  const [width, height] = size('story-tall.png');
  assert.ok(width === 1600 && height! > width, 'the picture for a phone stands upright');
  const { example } = facts();
  for (const text of ['You write a rule.', 'Your agent breaks it.', 'Lawcheck stops it.', example.why, example.file, example.call, example.message, `Line ${example.line}`, 'Commit refused']) assert.ok(picture.includes(text), `the alt text of the picture says ${text}`);
  assert.ok(CARD.alt.includes(`"${HEADLINE.join(' ')}"`) && read('site/landing/check.mjs').includes(`'${HEADLINE.join(' ')}'`), 'the card, its alt text and the page say the same headline');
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
  assert.deepEqual(sheetProblems(null), ['the page has no styles']);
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
  assert.equal(land('/docs'), 'https://chrisdudek.com/toolbox/lawcheck/docs');
  assert.equal(land('/docs/'), 'https://chrisdudek.com/toolbox/lawcheck/docs');
  for (const page of pages) {
    const target = page === 'index' ? 'https://chrisdudek.com/toolbox/lawcheck/docs' : `https://chrisdudek.com/toolbox/lawcheck/docs/${page}.html`;
    assert.equal(land(`/docs/${page}`), target, page);
    assert.equal(land(`/docs/${page}.html`), target, `${page}.html`);
  }
  assert.equal(land('/docs/unknown-page'), undefined);
  for (const redirect of file.redirects) {
    const listed = /\(([a-z0-9|-]+)\)/.exec(redirect.source)?.[1];
    if (listed) assert.deepEqual(listed.split('|'), [...pages].filter((id) => id !== 'index'), redirect.source);
  }
});

test('test 2500: the host of the landing page lets a browser keep the icons and the card for a day and the files of assets/ for a year, and names no such time for the page, its data and llms.txt, which change under one address (control)', () => {
  const { headers } = JSON.parse(read('site/landing/public/vercel.json')) as { headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }> };
  const kept = (path: string): string[] => headers.filter(({ source }) => new RegExp(`^${source}$`).test(path)).flatMap((rule) => rule.headers.filter(({ key }) => key === 'Cache-Control').map(({ value }) => value));
  const { texts } = site();
  const icons = [...texts['index.html']!.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)].map((match) => match[1]!);
  assert.equal(icons.length, 4);
  for (const path of [...icons, ...icons.map((icon) => icon.replace('/toolbox/lawcheck', '')), ...['og.png', 'story.png', 'story-tall.png'].flatMap((file) => [`/${file}`, `/toolbox/lawcheck/${file}`])]) assert.deepEqual(kept(path), ['public, max-age=86400, stale-while-revalidate=604800'], path);
  assert.deepEqual(kept('/toolbox/lawcheck/assets/x/mark.svg'), ['public, max-age=31536000, immutable']);
  for (const path of ['/', '/404.html', '/llms.txt', '/robots.txt', '/sitemap.xml']) assert.deepEqual(kept(path), [], path);
});

test('test 1426: the first contact says one thing: README.md, docs/index.md, package.json and the headline of the landing page open with "Your AI agent must follow your rules.", README.md, docs/index.md, the description of the landing page and llms.txt give the same sentence that says what Lawcheck is, and README.md, docs/index.md and the landing page each show a law with may_use and a script rule, the rule file, and a finding of each', () => {
  const opener = 'Your AI agent must follow your rules.';
  const what = 'Lawcheck is an open-source command-line tool that checks the code of your AI agent against your rules, in a git hook and in CI.';
  const fragments = new Fragments(ROOT);
  assert.equal(HEADLINE.join(' '), opener);
  assert.ok(read('README.md').startsWith(`# Lawcheck\n\n## ${opener}\n\n<picture>`), 'README.md opens with the headline and the picture');
  assert.equal(fragments.sentence('README.md', opener, 'Lawcheck is'), what);
  assert.ok(read('docs/index.md').startsWith(`# Lawcheck\n\n${opener} ${what} `), 'docs/index.md opens with both sentences');
  const { texts } = site();
  const { languages, head } = facts();
  const description = `${what} Free, ${languages.names.length} languages.`;
  assert.equal(head.title, 'Lawcheck: your AI agent must follow your rules');
  assert.equal(head.description, description);
  assert.equal(head.definition, what);
  assert.ok(texts['index.html']!.includes(`<meta name="description" content="${description}">`));
  assert.ok(texts['llms.txt']!.includes(`> ${what}\n`));
  const manifest = (JSON.parse(read('package.json')) as { description: string }).description;
  assert.equal(manifest, `${opener} Lawcheck checks its code against them in a git hook and in CI. ${languages.names.length} languages, free and open source.`);
  const shown = [
    { page: 'README.md', law: ['The same story, file by file', 'lawcheck: 0.1.0'], rule: ['The same story, file by file', 'export async function check'], finding: ['The same story, file by file', '$ lawcheck check'] },
    { page: 'docs/index.md', law: ['A rule and a finding', 'lawcheck: 0.1.0'], rule: ['A rule and a finding', 'const clock'], finding: ['A rule and a finding', 'lawcheck: FAIL'] },
  ];
  for (const { page, law, rule, finding } of shown) {
    const written = parse(fragments.code(page, law[0]!, law[1]!).code) as { rules: Record<string, unknown>; types: Record<string, { may_use?: string[]; rules?: string[] }> };
    const ruled = Object.values(written.types).find((type) => type.may_use !== undefined && type.rules !== undefined);
    assert.ok(ruled, `${page}: one type of the law has may_use and rules`);
    const id = ruled.rules![0]!;
    assert.ok(id in written.rules, `${page}: the law names ${id}`);
    assert.match(fragments.code(page, rule[0]!, rule[1]!).code, /^(?:const clock = .*\n\n)?export async function check\(/);
    const output = fragments.code(page, finding[0]!, finding[1]!).code;
    assert.match(output, /  error\[forbidden-use\]  /, `${page}: a finding of may_use`);
    assert.ok(output.includes(`  error[${id}]  `), `${page}: a finding of ${id}`);
  }
  const landing = texts['index.html']!.replace(/<[^>]+>/g, '');
  const shows = (text: string): boolean => landing.includes(text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
  for (const start of ['lawcheck: 0.1.0', 'export async function check', "import { toReply }", '$ lawcheck check']) assert.ok(shows(fragments.code('README.md', 'The same story, file by file', start).code), `the landing page shows the whole block of README.md that starts with ${start}`);
  assert.match(landing, /  error\[forbidden-use\]  /, 'the landing page: a finding of may_use');
  assert.match(landing, /  error\[no-refunds\]  /, 'the landing page: a finding of no-refunds');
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
  const config = read('site/.vitepress/config.ts');
  assert.ok(config.includes('    ...iconHead(BASE.slice(0, -1)),\n'), 'the documentation links the icons from every page');
  assert.ok(config.includes('    copyIcons(site.outDir);\n'), 'the documentation serves the icons');
  const { texts } = site();
  for (const name of ['index.html', '404.html']) assert.deepEqual(iconLinkProblems(texts[name]!, name, '/toolbox/lawcheck'), [], `the landing page links the icons from ${name}`);
});

test('test 1512: llms.txt of the landing page says what Lawcheck is, how to install it, which agents it works with and links the documentation, GitHub and npm, in the words the page shows; that of the documentation lists every page with its title, address and description; each fault planted is named (control)', () => {
  const shown = facts();
  const text = site().texts['llms.txt']!;
  assert.deepEqual(llmsProblems(text, shown), []);
  assert.ok(text.startsWith(`# Lawcheck\n\n> ${shown.head.definition}\n`), text);
  assert.ok(shown.head.definition.startsWith('Lawcheck is an open-source command-line tool that checks '), shown.head.definition);
  const page = site().texts['index.html']!;
  assert.equal(plain(/<p class="is">([\s\S]*?)<\/p>/.exec(page)![1]!), shown.head.definition, 'the page shows the sentence');
  assert.equal(page.split(JSON.stringify(shown.head.definition)).length - 1, 2, 'the data gives the sentence for the site and for the tool');
  assert.ok(text.includes('\n```\nnpm install --global lawcheck\n```\n'), text);
  for (const agent of ['Claude Code', 'Codex', 'Copilot CLI', 'Antigravity CLI', 'Another agent']) assert.ok(text.includes(`\n### ${agent}\n`), agent);
  for (const link of ['https://chrisdudek.com/toolbox/lawcheck/docs', 'https://chrisdudek.com/toolbox/lawcheck/docs/llms.txt', 'https://github.com/krzysztofdudek/Lawcheck', 'https://www.npmjs.com/package/lawcheck', 'https://github.com/krzysztofdudek/Lawcheck/issues']) assert.ok(text.includes(`](${link})\n`), link);
  assert.deepEqual(llmsProblems(text.replace(/\n- \[Report a problem\][^\n]*/, ''), shown), ['llms.txt does not link Report a problem at https://github.com/krzysztofdudek/Lawcheck/issues']);
  assert.deepEqual(llmsProblems(text.replace('## Documentation: rules', '## Rules'), shown), ['llms.txt lists the documentation in 3 groups with pages, not in at least 4']);
  assert.deepEqual(llmsProblems(text.replace(/\n- \[npm\][^\n]*/, ''), shown), ['llms.txt does not link npm at https://www.npmjs.com/package/lawcheck']);
  assert.deepEqual(llmsProblems(text.replace('### Codex\n', ''), shown), ['llms.txt does not name the agent Codex with its commands']);
  assert.deepEqual(llmsProblems(text.replace('npm install --global lawcheck', 'npm i lawcheck'), shown), ['llms.txt does not give the install command npm install --global lawcheck']);
  assert.deepEqual(llmsProblems(text.replace('```\n/lawcheck:setup', '```\n/setup'), shown), ['llms.txt does not give the command /lawcheck:setup']);
  assert.deepEqual(llmsProblems(text.replace('chmod +x', 'chmod'), shown), ['llms.txt does not give the commands of the git hook']);
  assert.deepEqual(llmsProblems(text.replace(`> ${shown.head.definition}`, '> A tool.'), shown), ['llms.txt does not say what Lawcheck is in the sentence of the page']);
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

test('test 1513: the JSON-LD of the landing page names the WebSite, the WebPage, the SoftwareApplication and the FAQPage by their ids and ties them to each other, the tool with an image, its author the Person of chrisdudek.com, and the questions in the words the page shows; each page of the documentation names its WebSite and a TechArticle about the tool by the same author; each fault planted is named (control)', () => {
  assert.deepEqual(AUTHOR, PERSON);
  const ref = (name: string) => ({ '@id': `https://chrisdudek.com/toolbox/lawcheck#${name}` });
  const author = { '@id': PERSON['@id'] };
  const website = { '@type': 'WebSite', ...ref('website') };
  const webPage = { '@type': 'WebPage', ...ref('page'), isPartOf: ref('website'), mainEntity: ref('software'), author };
  const application = { '@type': 'SoftwareApplication', ...ref('software'), isPartOf: ref('website'), image: 'https://chrisdudek.com/toolbox/lawcheck/og.png', author };
  const source = { '@type': 'SoftwareSourceCode', author };
  const faq = { '@type': 'FAQPage', ...ref('questions'), isPartOf: ref('page'), mainEntity: [{ '@type': 'Question', name: 'Does it call a model?', acceptedAnswer: { '@type': 'Answer', text: 'No, it reads code.' } }] };
  const asked = '<div class="asked"><details><summary><h3>Does it call a model?</h3></summary><p>No, it <b>reads</b> code.</p></details></div>';
  const graph = (changed: { website?: object; webPage?: object; application?: object; faq?: object; person?: object } = {}, body = asked): string[] =>
    graphProblems(ld([{ ...website, ...changed.website }, { ...webPage, ...changed.webPage }, { ...application, ...changed.application }, source, { ...PERSON, ...changed.person }, { ...faq, ...changed.faq }]) + body);
  assert.deepEqual(graph(), []);
  assert.deepEqual(graph({ website: { '@id': undefined }, application: { isPartOf: undefined } }), ['the WebSite of the JSON-LD has the @id undefined, not https://chrisdudek.com/toolbox/lawcheck#website', 'the SoftwareApplication of the JSON-LD does not name the WebSite as its isPartOf']);
  assert.deepEqual(graph({ webPage: { mainEntity: undefined, author: undefined } }), ['the WebPage of the JSON-LD does not name the SoftwareApplication as its mainEntity', 'the WebPage of the JSON-LD does not name https://chrisdudek.com/#person as its author']);
  assert.deepEqual(graph({ application: { image: undefined }, person: { sameAs: [] } }), ['the SoftwareApplication of the JSON-LD has no image', 'the SoftwareApplication of the JSON-LD: the author\'s sameAs does not hold https://github.com/krzysztofdudek']);
  assert.deepEqual(graph({ application: { author: { ...PERSON, '@id': undefined } } }), ['the SoftwareApplication of the JSON-LD: the author\'s @id is undefined, not "https://chrisdudek.com/#person"']);
  assert.deepEqual(graph({ faq: { mainEntity: [] } }), ['the FAQPage of the JSON-LD holds 0 questions and the page 1, and it lacks "Does it call a model?" with the answer the page gives']);
  assert.deepEqual(graph({}, asked.replace('reads', 'runs')), ['the FAQPage of the JSON-LD holds 1 questions and the page 1, and it lacks "Does it call a model?" with the answer the page gives']);
  assert.deepEqual(graph({}, ''), ['index.html shows no questions']);
  assert.deepEqual(graphProblems(site().texts['index.html']!), []);
  assert.deepEqual(graphProblems('<script type="application/ld+json">{</script>').length, 1);
  assert.deepEqual(graphProblems(''), ['index.html has 0 JSON-LD blocks, not one']);

  const docsSite = { '@type': 'WebSite', '@id': 'https://chrisdudek.com/toolbox/lawcheck/docs/#website' };
  const article = { '@type': 'TechArticle', headline: 'Install', description: 'Lawcheck is one program.', url: 'https://chrisdudek.com/toolbox/lawcheck/docs/install.html', inLanguage: 'en', isPartOf: { '@id': 'https://chrisdudek.com/toolbox/lawcheck/docs/#website' }, about: { '@id': 'https://chrisdudek.com/toolbox/lawcheck#software' }, author: PERSON };
  const page = (graph: unknown[]): string => `<html lang="en"><head><meta name="description" content="Lawcheck is one program."><link rel="canonical" href="https://chrisdudek.com/toolbox/lawcheck/docs/install.html"><meta property="og:title" content="Install | Lawcheck docs">${ld(graph)}</head></html>`;
  assert.deepEqual(articleProblems(page([docsSite, article]), 'install.html'), []);
  assert.deepEqual(articleProblems(page([docsSite, { ...article, headline: 'Setup', inLanguage: 'pl' }]), 'install.html'), ['install.html: the TechArticle\'s headline is "Setup", not "Install"', 'install.html: the TechArticle\'s inLanguage is "pl", not "en"']);
  assert.deepEqual(articleProblems(page([{ ...docsSite, '@id': 'https://chrisdudek.com/toolbox/lawcheck#website' }, { ...article, about: { '@id': 'https://chrisdudek.com/toolbox/lawcheck' }, isPartOf: undefined }]), 'install.html'), ['install.html: the WebSite of the JSON-LD has the @id "https://chrisdudek.com/toolbox/lawcheck#website", not https://chrisdudek.com/toolbox/lawcheck/docs/#website', 'install.html: the TechArticle is not part of the WebSite', 'install.html: the TechArticle is not about https://chrisdudek.com/toolbox/lawcheck#software']);
  assert.deepEqual(articleProblems(page([docsSite]), 'install.html'), ['install.html: the JSON-LD has no TechArticle']);
  assert.deepEqual(articleProblems(page([docsSite, { ...article, author: { ...PERSON, url: 'https://github.com/krzysztofdudek' } }]), 'install.html'), ['install.html: the TechArticle: the author\'s url is "https://github.com/krzysztofdudek", not "https://chrisdudek.com"']);
});

test('test 1514: the author\'s name in the footer of the landing page and of every page of the documentation is a link to chrisdudek.com (control)', () => {
  const footer = /<section class="field end"[\s\S]*?<\/section>/.exec(site().texts['index.html']!)?.[0] ?? '';
  assert.deepEqual(authorProblems(site().texts['index.html']!, 'p'), []);
  assert.ok(footer.includes('Made by <a href="https://chrisdudek.com">Krzysztof Dudek</a>.'), footer);
  assert.ok(read('site/.vitepress/theme/Foot.vue').includes('Made by <a :href="author.url" target="_self">{{ author.name }}</a>'));
  assert.match(read('site/.vitepress/config.ts'), /foot: \{\s+author: AUTHOR,/);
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
  assert.deepEqual(twitterProblems(tags.replace('name="twitter:image" content="https://chrisdudek.com/toolbox/lawcheck/og.png"', 'name="twitter:image" content="/og.png"'), 'p'), ['p: twitter:image is ["/og.png"], not once the og:image ["https://chrisdudek.com/toolbox/lawcheck/og.png"]']);
  assert.equal(twitterProblems(tags.replace(/<meta name="twitter:image:alt"[^>]*>/, ''), 'p').length, 1);
  assert.equal(twitterProblems(tags + tags, 'p').length, 4);
});
