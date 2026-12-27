// Run: npm --prefix site run build:landing. Writes the page into .vitepress/dist, the folder that landing.yml checks and deploys, or into the folder it is given.
// index.html, 404.html and llms.txt hold the words. Each {{name}} in them is filled here with a fact of the repository, and the build stops at a name that one side does not know.
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { posterCss } from '../../brand/css.mjs';
import tokens from '../../brand/tokens.json' with { type: 'json' };
import { HOME, PATH } from '../theme/address.mjs';
import { BARS_CSS, footer, siteBar, toolBar } from '../theme/bars.mjs';
import { chapters, writeChapterFiles } from '../theme/film.ts';
import { copyIcons } from '../theme/seo.mjs';
import { facts, pageUrl } from './facts.ts';
import { earlyTags, headTags } from './head.mjs';
import { factParts } from './parts.mjs';
import { dated, questionsOf, typeset } from './words.mjs';

const here = import.meta.dirname;
const read = (path) => readFileSync(join(here, path), 'utf8');
const PAGES = ['index.html', '404.html', 'llms.txt'];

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

const FONT = /url\('@lc-modules\/([^']+)'\)/g;

// The styles stand in the page itself, so the first text waits for no second answer of the host.
function styles(base) {
  const sheet = `${posterCss(tokens)}${read('../theme/headline.css')}${read('../theme/fonts.css')}\n${read('style.css')}`;
  const fonts = [...sheet.matchAll(FONT)].map((match) => match[1]);
  const own = sheet.replace(FONT, (_, path) => `url('${base}fonts/${basename(path)}')`);
  const small = own.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n\s*/g, '\n').replace(/\n+/g, '\n').trim();
  return { fonts, sheet: `${BARS_CSS}\n${small}` };
}

// A browser may keep assets/ for a year, so the name of the folder changes with anything in it. The fonts are counted by the lock file they come from.
function assetBase() {
  const parts = ['../theme/headline.css', '../theme/fonts.css', '../package-lock.json'].map(read);
  return `${PATH}/assets/${createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 10)}/`;
}

// The sitemap of the one page, whose address is on chrisdudek.com; that site names it in its robots.txt.
const sitemapOf = (date) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n<url><loc>${HOME}</loc><lastmod>${date}</lastmod></url>\n</urlset>\n`;

const withBars = (html, place, bar) => html.replace(`{{${place}}}`, () => `${siteBar()}\n${bar}`).replace('{{foot}}', () => footer());

// Every text of the site by its path.
export function site() {
  const [shown, base, { date }] = [facts(), assetBase(), dated()];
  const { fonts, sheet } = styles(base);
  const files = fonts.map((path) => ({ path, to: `${base.slice(1)}fonts/${basename(path)}` }));
  const own = {
    script: `<script>${read('page.js').trim()}</script>`,
    early: earlyTags(files.map(({ to }) => `/${to}`), sheet),
    head: '{{head}}',
    path: PATH,
    home: HOME,
    // Put in after the words are set, or typeset would change the shared text.
    bars: '{{bars}}',
    'lost-bars': '{{lost-bars}}',
    foot: '{{foot}}',
  };
  const pages = filled(Object.fromEntries(PAGES.map((name) => [name, read(name)])), { ...factParts(shown), ...own });
  const index = withBars(typeset(pages['index.html']), 'bars', toolBar('tool', 'page'));
  return {
    texts: {
      ...pages,
      '404.html': withBars(pages['404.html'], 'lost-bars', toolBar('tool', 'true')),
      'index.html': index.replace('{{head}}', () => headTags(shown, questionsOf(index), date)),
      'robots.txt': 'User-agent: *\nAllow: /\n',
      [`${PATH.slice(1)}/sitemap.xml`]: sitemapOf(date),
    },
    fonts: files,
  };
}

export const index = () => site().texts['index.html'];

// `modules` is the folder that holds the packages of the fonts, site/node_modules after npm --prefix site ci.
export async function build(folder, modules = join(here, '..', 'node_modules')) {
  const { texts, fonts } = site();
  rmSync(folder, { recursive: true, force: true });
  cpSync(join(here, 'public'), folder, { recursive: true });
  for (const [path, text] of Object.entries(texts)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  for (const { path, to } of fonts) {
    mkdirSync(dirname(join(folder, to)), { recursive: true });
    cpSync(join(modules, path), join(folder, to));
  }
  copyIcons(folder);
  await writeChapterFiles(join(folder, 'film'));
  copyUnderPath(folder);
}

// The page once more, byte for byte, with its llms.txt, its card, the two pictures of README.md, its icons and the files of its tutorial. Its fonts are written there alone.
function copyUnderPath(folder) {
  const under = join(folder, PATH);
  mkdirSync(join(under, 'film'), { recursive: true });
  for (const file of ['index.html', 'llms.txt', 'og.png', 'story.png', 'story-tall.png']) cpSync(join(folder, file), join(under, file));
  for (const { files } of chapters()) for (const { name } of Object.values(files)) cpSync(join(folder, 'film', name), join(under, 'film', name));
  copyIcons(under);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const folder = resolve(process.argv[2] ?? join(here, '.vitepress', 'dist'));
  await build(folder);
  console.log(`landing: built ${folder}`);
}
