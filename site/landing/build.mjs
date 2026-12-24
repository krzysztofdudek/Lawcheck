// Run: npm --prefix site run build:landing. Writes the page into .vitepress/dist, the folder that landing.yml checks and deploys, or into the folder it is given.
// index.html, 404.html and llms.txt hold the words. Each {{name}} in them is filled here with a fact of the repository or with what record.json holds, and the build stops at a name that one side does not know.
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { css } from '../../brand/css.mjs';
import { CANONICAL, GITHUB, manifest, NPM, themeColor, tokens } from '../theme/brand.ts';
import { CARD, cardHead, twitterHead } from '../theme/card.mjs';
import { writeChapterFiles } from '../theme/film.ts';
import { AUTHOR, copyIcons, iconHead, jsonLdText, SOFTWARE_ID } from '../theme/seo.mjs';
import { edits, mend, prose, shop } from './edits.mjs';
import { facts, numberWord, pageFactProblems, pageUrl } from './facts.ts';
import { author } from './page/facts/author.js';
import { commands } from './page/facts/commands.js';
import { languages } from './page/facts/languages.js';
import { links } from './page/facts/links.js';
import { product } from './page/facts/product.js';
import { mark } from './page/look/mark.js';
import { page } from './page/page.js';
import { closure, hashOf, sources } from './sources.mjs';
import { escape, finding, printed } from './stage/output.mjs';

const here = import.meta.dirname;
const START = 'stage/story.mjs';
const read = (path) => readFileSync(join(here, path), 'utf8');
const code = (text) => `<pre tabindex="0">${text}</pre>`;

export function filled(texts, fills) {
  const used = new Set();
  const fill = (text, file) =>
    text.replace(/\{\{([\w:-]+)\}\}/g, (place, name) => {
      if (name.startsWith('doc:')) return pageUrl(name.slice(4));
      if (fills[name] === undefined) throw new Error(`site/landing: ${file} has the place ${place}, and build.mjs has nothing for it`);
      used.add(name);
      return fills[name];
    });
  const out = Object.fromEntries(Object.entries(texts).map(([file, text]) => [file, fill(text, file)]));
  const idle = Object.keys(fills).filter((name) => !used.has(name));
  if (idle.length > 0) throw new Error(`site/landing: no page has a place for ${idle.map((name) => `{{${name}}}`).join(', ')}`);
  return out;
}

// A record of another version, or of files that changed since, shows output that nobody got.
export function recordProblems(record, version, files, changes = { edits, mend, prose, shop }) {
  const again = 'run npm run build, then node site/landing/record.mjs';
  const out = [];
  if (record.lawcheck !== version) out.push(`site/landing/record.json holds the output of Lawcheck ${record.lawcheck}, and package.json says ${version}: ${again}`);
  if (record.from !== hashOf(files, changes)) out.push(`site/landing/record.json was made from other files than page/, law/, tests/ and edits.mjs hold now: ${again}`);
  return out;
}

const changed = (diff) =>
  diff
    .split('\n')
    .filter((line) => !/^(index|diff|---|new file|@@)/.test(line))
    .map((line) => {
      if (line.startsWith('+++')) return `<b>${escape(line.slice(6))}</b>`;
      const kind = { '+': 'plus', '-': 'minus' }[line[0]];
      return kind ? `<span class="${kind}">${escape(line)}</span>` : escape(line);
    })
    .join('\n');

function changeOf(edit, record) {
  const { diff, check, tests } = record.edits.find(({ id }) => id === edit.id);
  const verdict = check.exit === 0 ? '<b class="good">passed</b>' : '<b class="bad">stopped</b>';
  const passed = `${tests.pass} of ${tests.tests} tests passed.`;
  const { mended } = record;
  const after = edit.id === mend.of ? `<p>The agent mended it. The footer keeps its command and takes it from the facts.</p>${code(changed(mended.diff))}${code(printed(mended.check))}` : '';
  return `<li><details class="file"><summary>${edit.saw} ${verdict}</summary><p>${edit.because} ${edit.found} ${passed}</p>${code(changed(diff))}${code(printed(check))}${after}</details></li>`;
}

function shownRecord(record, files) {
  const outline = / d="([^"]+)"/.exec(read('../../brand/mark.svg'))[1];
  const law = files['.lawcheck/law.yaml'];
  const paragraphs = record.prose.rule.split('\n\n').map((one) => `<p>${escape(one)}</p>`).join('');
  return {
    mark: `<svg width="0" height="0" class="hold" aria-hidden="true"><defs><path id="tree-mark" fill="currentColor" fill-rule="evenodd" d="${outline}"/></defs></svg>`,
    logo: mark(),
    law: escape(law.trimEnd()),
    rule: escape(files['.lawcheck/rules/typed-by-hand.mjs'].trimEnd()),
    root: escape(`${law.trimEnd().replace(/\s*\n\s*/g, '   ')}   `.repeat(9)),
    tests: String(record.clean.tests.tests),
    model: record.prose.model,
    sentence: escape(record.prose.rule.split('\n')[0]),
    'prose:rule': paragraphs,
    'prose:check': printed(record.prose.check),
    'prose:line': printed(finding(record.prose.check)),
    'shop:law': escape(shop.main['.lawcheck/law.yaml'].trimEnd()),
    'shop:hook': escape(shop.main['.githooks/pre-commit'].trimEnd()),
    'shop:commit': printed(record.shop.commit),
    'shop:debt': printed(record.shop.debt),
    changes: edits.map((edit) => changeOf(edit, record)).join('\n'),
    ...Object.fromEntries(Object.entries(page).map(([name, draw]) => [`part:${name}`, draw()])),
  };
}

function tutorial(chapters) {
  if (chapters.length === 0) return '';
  const card = ({ page: id, number, title, href, poster }) =>
    `<a id="tutorial-${id}" class="chapter" href="${href}"><img alt="" loading="lazy" src="${poster}" width="1920" height="1080"><span>${escape(title)}</span><small>Chapter ${number}</small></a>`;
  const count = numberWord(chapters.length);
  const big = `${count[0].toUpperCase()}${count.slice(1)} ${chapters.length === 1 ? 'chapter' : 'chapters'}, each a real session.`;
  return `<section id="tutorial" aria-labelledby="chapters">\n    <h2 id="chapters">The tutorial</h2>\n    <div class="body">\n      <p class="big">${big}</p>\n      <div class="chapters">${chapters.map(card).join('')}</div>\n    </div>\n  </section>`;
}

function shownFacts(shown) {
  const copy = (line) => `<div class="copy"><code>${escape(line)}</code></div>`;
  const { 'Claude Code': claude, Codex: codex, 'Copilot CLI': copilot, 'Another agent': other } = shown.agents;
  const ahead = `<p>This page already describes the next release. The <a href="${GITHUB}/blob/main/CHANGELOG.md">changelog</a> lists under Unreleased what ${shown.head.version} does not have.</p>`;
  return {
    version: `<span class="version">${shown.head.version}</span>`,
    ahead: shown.head.ahead ? ahead : '',
    license: shown.license,
    languages: shown.languages.word,
    install: shown.install.map(copy).join('\n          '),
    plugin: claude.map(copy).join('\n          '),
    hook: shown.hook.map(copy).join('\n          '),
    needs: shown.needs,
    gate: shown.gate,
    missed: shown.missed,
    pilot: shown.pilot.sentence,
    measured: shown.pilot.linked,
    sessions: shown.pilot.reached.map((reached) => (reached ? '<i class="reached"></i>' : '<i></i>')).join(''),
    tutorial: tutorial(shown.chapters),
    author: `<a href="${AUTHOR.url}">${AUTHOR.name}</a>`,
    'llms:install': shown.install.join('\n'),
    'llms:claude': claude.join('\n'),
    'llms:codex': codex.join('\n'),
    'llms:copilot': copilot.join('\n'),
    'llms:other': other.join('\n'),
    description: shown.head.description,
    github: shown.links.github,
    npm: shown.links.npm,
  };
}

const attribute = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pair = ([key, value]) => (value === '' ? ` ${key}` : ` ${key}="${attribute(value)}"`);
const tag = ([name, attributes]) => `<${name}${Object.entries(attributes).map(pair).join('')}>`;

function structured({ description, version, systems }) {
  const site = `${CANONICAL.landing}#website`;
  const application = {
    '@type': 'SoftwareApplication',
    '@id': SOFTWARE_ID,
    isPartOf: { '@id': site },
    name: 'Lawcheck',
    description,
    url: CANONICAL.landing,
    image: CARD.url,
    applicationCategory: 'DeveloperApplication',
    operatingSystem: systems.replace(' and ', ', '),
    softwareVersion: version,
    license: `https://spdx.org/licenses/${manifest.license}.html`,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    downloadUrl: NPM,
    sameAs: [GITHUB, NPM],
    author: AUTHOR,
  };
  return { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebSite', '@id': site, name: 'Lawcheck', url: CANONICAL.landing, description }, application] };
}

// What every page asks for before it paints. The fonts are named here so that they arrive in time for the first text.
const early = (base, fonts) => [
  ...iconHead(),
  ['meta', { name: 'theme-color', content: themeColor }],
  ...fonts.map((name) => ['link', { rel: 'preload', href: `${base}fonts/${name}`, as: 'font', type: 'font/woff2', crossorigin: '' }]),
  ['link', { rel: 'stylesheet', href: `${base}style.css` }],
];

function headOf(shown, base, scripts) {
  const { title, description } = shown.head;
  const address = [
    ['link', { rel: 'canonical', href: CANONICAL.landing }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:site_name', content: 'Lawcheck' }],
    ['meta', { property: 'og:title', content: title }],
    ['meta', { property: 'og:description', content: description }],
    ['meta', { property: 'og:url', content: CANONICAL.landing }],
    ...cardHead(),
    ...twitterHead(title, description),
  ];
  const loads = [
    ...scripts.map((path) => ['link', { rel: 'modulepreload', href: `${base}${path}` }]),
    ['link', { rel: 'preload', href: `${base}record.json`, as: 'fetch', crossorigin: '' }],
  ];
  const story = `<script type="module" src="${base}${START}"></script>`;
  return [...address.map(tag), `<script type="application/ld+json">${jsonLdText(structured(shown.head))}</script>`, ...loads.map(tag), story].join('\n');
}

// The page's own files as the browser gets them: its scripts, its parts, and under edits/ the files of each change with all they import.
function browserFiles(record, files) {
  const own = Object.fromEntries(Object.entries(files).filter(([path]) => path.startsWith('page/')));
  const stage = readdirSync(join(here, 'stage')).map((name) => `stage/${name}`);
  const all = { ...own, ...Object.fromEntries([...stage, 'edits.mjs'].map((path) => [path, read(path)])) };
  const scripts = [...closure(all, START)];
  const out = Object.fromEntries([...scripts, ...Object.keys(own)].map((path) => [path, all[path]]));
  const partOf = (id) => [...edits, mend].find((edit) => edit.id === id).part;
  for (const { id, files: written } of [...record.edits, record.mended]) {
    const version = { ...own, ...written };
    for (const path of closure(version, `page/parts/${partOf(id)}.js`)) out[`edits/${id}/${path}`] = version[path];
  }
  const told = ({ id, check, lines, files: written }) => ({ id, check, lines, files: written });
  const judged = { check: record.prose.check };
  out['record.json'] = JSON.stringify({ files: own, edits: record.edits.map(told), mended: told(record.mended), prose: judged });
  return { out, scripts };
}

const FONT = /url\('@lc-modules\/([^']+)'\)/g;

function styles() {
  const faces = read('../theme/fonts.css');
  const fonts = [...faces.matchAll(FONT)].map((match) => match[1]);
  const local = faces.replace(FONT, (_, path) => `url('fonts/${basename(path)}')`);
  return { fonts, sheet: [local, css(tokens), read('style.css')].join('\n') };
}

function problemsOf(record, files, shown) {
  const own = { author, commands, languages, links, product };
  return [...pageFactProblems(own, shown), ...recordProblems(record, manifest.version, files)];
}

// Every text of the site by its path. A browser may keep assets/ for a year, so the name of the folder changes with anything in it.
// The fonts are counted by the lock file they come from.
export function site() {
  const [shown, files, record] = [facts(), sources(), JSON.parse(read('record.json'))];
  const problems = problemsOf(record, files, shown);
  if (problems.length > 0) throw new Error(problems.join('\n'));
  const { fonts, sheet } = styles();
  const { out, scripts } = browserFiles(record, files);
  out['style.css'] = sheet;
  const hash = createHash('sha256').update(JSON.stringify([out, read('../package-lock.json')])).digest('hex').slice(0, 10);
  const base = `/assets/${hash}/`;
  const fills = {
    ...shownFacts(shown),
    ...shownRecord(record, files),
    early: early(base, fonts.map((path) => basename(path))).map(tag).join('\n'),
    head: headOf(shown, base, scripts),
  };
  const pages = filled(Object.fromEntries(['index.html', '404.html', 'llms.txt'].map((name) => [name, read(name)])), fills);
  const assets = Object.fromEntries(Object.entries(out).map(([path, text]) => [`${base.slice(1)}${path}`, text]));
  return {
    texts: {
      ...pages,
      ...assets,
      'robots.txt': `User-agent: *\nAllow: /\n\nSitemap: ${CANONICAL.landing}sitemap.xml\n`,
      'sitemap.xml': `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${CANONICAL.landing}</loc><lastmod>${shown.head.date}</lastmod></url></urlset>\n`,
    },
    fonts: fonts.map((path) => ({ path, to: `${base.slice(1)}fonts/${basename(path)}` })),
  };
}

// `modules` is the folder that holds the packages of the two fonts, site/node_modules after npm --prefix site ci.
export async function build(folder, modules = join(here, '..', 'node_modules')) {
  const { texts, fonts } = site();
  rmSync(folder, { recursive: true, force: true });
  cpSync(join(here, 'public'), folder, { recursive: true });
  for (const [path, text] of Object.entries(texts)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  for (const { path, to } of fonts) cpSync(join(modules, path), join(folder, to));
  copyIcons(folder);
  await writeChapterFiles(join(folder, 'film'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const folder = resolve(process.argv[2] ?? join(here, '.vitepress', 'dist'));
  await build(folder);
  console.log(`landing: built ${folder}`);
}
