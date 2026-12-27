import { createRequire } from 'node:module';
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { defineConfig, type HeadConfig } from 'vitepress';
import topics from '../../docs/topics.json' with { type: 'json' };
import {
  brandStyles,
  dropEmptyIcons,
  CANONICAL,
  codeThemeOfBrand,
  fontPreloads,
  GITHUB,
  LINK,
  manifest,
  NPM,
  REPOSITORY,
  viteShared,
} from '../theme/brand.ts';
import { DOCS_PATH } from '../theme/address.mjs';
import { BARS_CSS, footer, siteBar, THEME_COLOR, toolBar } from '../theme/bars.mjs';
import { cardHead, twitterHead } from '../theme/card.mjs';
import { addedOn, changedOn } from '../theme/dates.mjs';
import { chapterOf } from '../theme/film.ts';
import { lostPage } from '../theme/lost.mjs';
import { AUTHOR, copyIcons, iconHead, jsonLdText } from '../theme/seo.mjs';
import { countVisits } from '../theme/visits.mjs';
import { heads, headProblems, llms, SITE_NAME, structured, type Dates, type Head } from './head.ts';
import { dressMarkdown, pageId, read } from './markdown.ts';
import { mendTheme } from './mend-theme.ts';
import { placeOf, type Place } from './place.ts';

const BASE = `${DOCS_PATH}/`;
const LOST = 'This page is not in the documentation';
const LOST_HOME = 'Documentation home';
const BRAND = `lawcheck ${manifest.version}`;

const changed: Map<string, string> = changedOn(REPOSITORY, 'docs');
const added: Map<string, string> = addedOn(REPOSITORY, 'docs');
const sourceOf = (id: string): string => `docs/${id}.md`;
function datesOf(id: string): Dates {
  const source = sourceOf(id);
  return { published: added.get(source), changed: changed.get(source) };
}
const idOf = (address: string): string => (address === '' ? 'index' : address.replace(/\.html$/, ''));
const textOf = (id: string): string => readFileSync(join(REPOSITORY, sourceOf(id)), 'utf8');

// The site was dark before it took the look of the landing page, and it wrote that into the browser of every visitor, who had chosen nothing. That word goes once, so that they see the light page first too.
const FORGET_OLD_LOOK = 'try{if(!localStorage.getItem("lawcheck-look")){localStorage.removeItem("vitepress-theme-appearance");localStorage.setItem("lawcheck-look","poster")}}catch{}';

// The site bar and the footer stand outside #app, so they are there without scripts and the grid of the pages ends above the footer.
// The router leaves the links in .vp-raw to the browser, which then moves the focus to #main from the skip link.
function withBars(html: string, current: 'page' | 'true'): string {
  return html
    .replace('</head>', () => `<style>${BARS_CSS}</style>\n</head>`)
    .replace('<div id="app">', () => `<div class="vp-raw">\n${siteBar()}\n</div>\n<div id="app">`)
    .replace('</body>', () => `${footer()}\n</body>`)
    .replace(/<a class="VPLink link[^"]*VPNavBarMenuLink[^"]*"/, (link) => `${link} aria-current="${current}"`);
}

const meta = (key: 'name' | 'property', name: string, content: string): HeadConfig => ['meta', { [key]: name, content }];

function headTags(head: Head, trail: string[]): HeadConfig[] {
  const { published, changed: last } = datesOf(head.id);
  const about: HeadConfig[] = [meta('property', 'og:type', 'website')];
  if (trail.length > 0) {
    about[0] = meta('property', 'og:type', 'article');
    if (published) about.push(meta('property', 'article:published_time', published));
    if (last) about.push(meta('property', 'article:modified_time', last));
    about.push(meta('property', 'article:section', head.section), meta('property', 'article:author', AUTHOR.url));
  }
  return [
    ['link', { rel: 'canonical', href: head.url }],
    meta('name', 'robots', 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'),
    meta('name', 'author', AUTHOR.name),
    ['link', { rel: 'author', href: AUTHOR.url }],
    ...about,
    meta('property', 'og:site_name', SITE_NAME),
    meta('property', 'og:locale', 'en_US'),
    meta('property', 'og:title', head.title),
    meta('property', 'og:description', head.description),
    meta('property', 'og:url', head.url),
    ...cardHead(),
    ...twitterHead(head.title, head.description),
    ['script', { type: 'application/ld+json' }, jsonLdText(structured(head, datesOf(head.id), trail))],
  ];
}

export default defineConfig({
  srcDir: '../docs',
  base: BASE,
  outDir: `.vitepress/dist${DOCS_PATH}`,
  lang: 'en',
  title: 'Lawcheck',
  titleTemplate: ':title | Lawcheck docs',
  description: manifest.description,
  // The page of the program is light, so these pages are light until a reader turns the switch, whatever the system prefers.
  // VitePress would turn the transitions off for a moment at the start of every page, and a phone would work out the style of the whole page once more for it.
  appearance: { initialValue: 'light', disableTransition: false },
  sitemap: {
    hostname: CANONICAL.docs,
    lastmodDateOnly: true,
    // chrisdudek.com serves the first page without a slash at its end, so its address is named whole.
    transformItems: (items) => items.map(({ url, ...item }) => {
      const address = url === '' ? CANONICAL.docsHome : url;
      return { ...item, url: address, lastmod: datesOf(idOf(url)).changed };
    }),
  },
  markdown: { theme: codeThemeOfBrand, config: dressMarkdown },
  head: [
    ...iconHead(BASE.slice(0, -1)),
    ['meta', { name: 'theme-color', content: THEME_COLOR }],
    ['script', {}, FORGET_OLD_LOOK],
    ['script', {}, countVisits],
  ],
  vite: {
    ...viteShared,
    plugins: [mendTheme(), brandStyles()],
    // The pages live in ../docs, and an import resolved from there would not find site/node_modules.
    resolve: { alias: { ...viteShared.resolve!.alias, vue: dirname(createRequire(import.meta.url).resolve('vue/package.json')) } },
  },
  transformPageData(pageData) {
    const id = pageId(pageData.relativePath);
    const head = heads.find((entry) => entry.id === id);
    if (!head) return;
    pageData.headers = read.get(id)!.outline.map(({ title, link }) => ({ level: 2, title, slug: link.slice(1), link, children: [] }));
    pageData.title = head.name;
    pageData.description = head.description;
    pageData.frontmatter.place = placeOf(id, datesOf(id).changed);
    const chapter = chapterOf(id);
    if (chapter) pageData.frontmatter.chapter = chapter;
    if (id === 'index') pageData.titleTemplate = false;
  },
  transformHead({ pageData, assets }) {
    const fonts = fontPreloads(assets, /\/(jetbrains-mono|archivo)-latin-wght-normal\.[\w-]+\.woff2$/);
    const head = heads.find((entry) => entry.id === pageId(pageData.relativePath));
    if (!head) return fonts;
    const { trail, heading } = pageData.frontmatter.place as Place;
    return [...headTags(head, trail.length > 0 ? [...trail.map((step) => step.text), heading] : []), ...fonts];
  },
  transformHtml(code, _, { pageData }) {
    return withBars(code, pageData.relativePath === 'index.md' ? 'page' : 'true');
  },
  buildEnd(site) {
    const problems = headProblems(heads, textOf);
    for (const name of readdirSync(site.outDir, { recursive: true, encoding: 'utf8' }).filter((path) => path.endsWith('.html') && path !== '404.html')) {
      const html = readFileSync(join(site.outDir, name), 'utf8');
      if (/<(h[1-6])[\s>]/.exec(html)?.[1] !== 'h1') problems.push(`${name}: the first heading is not the h1`);
      for (const tag of ['main', 'footer']) if ((html.match(new RegExp(`<${tag}[\\s>]`, 'g')) ?? []).length !== 1) problems.push(`${name}: the page has not exactly one ${tag}`);
    }
    if (problems.length > 0) throw new Error(`docs site: the head of a page is wrong\n${problems.join('\n')}`);
    const lost = join(site.outDir, '404.html');
    const links = [{ href: BASE, text: LOST_HOME }, { href: LINK.landing, text: 'About Lawcheck' }, { href: GITHUB, text: 'GitHub' }];
    const foot = /<section class="foot"[^]*?<\/section>/.exec(readFileSync(join(site.outDir, 'index.html'), 'utf8'))![0];
    const text = 'Its address may have changed. The menu of the home page lists every page.';
    writeFileSync(lost, lostPage(readFileSync(lost, 'utf8'), { brand: 'Lawcheck', heading: LOST, text, links, bar: toolBar('docs', 'true'), foot }));
    copyIcons(site.outDir);
    dropEmptyIcons(site.outDir);
    writeFileSync(join(site.outDir, 'llms.txt'), llms());
    const root = join(site.outDir, ...DOCS_PATH.split('/').map(() => '..').slice(1));
    copyFileSync(lost, join(root, '404.html'));
    writeFileSync(join(root, 'robots.txt'), 'User-agent: *\nAllow: /\n');
  },
  themeConfig: {
    siteTitle: false,
    logoLink: { link: LINK.landing, target: '_self', rel: '' },
    foot: {
      author: AUTHOR,
      version: BRAND,
      links: [
        { text: 'About Lawcheck', link: LINK.landing },
        { text: 'GitHub', link: GITHUB },
        { text: 'Report a problem', link: `${GITHUB}/issues` },
        { text: 'npm', link: NPM },
        { text: 'Changelog', link: '/changelog.html' },
      ],
    },
    nav: [
      { text: 'Docs', link: process.env.LAWCHECK_DOCS_URL ?? CANONICAL.docsHome, target: '_self', rel: '', noIcon: true },
      { text: 'GitHub<span class="cd-hidden"> (opens in a new tab)</span>', link: GITHUB, target: '_blank', rel: 'noopener noreferrer', noIcon: true },
    ],
    search: { provider: 'local', options: { _render: (text, env, md) => md.render(text, Object.assign(env, { search: true })) } },
    docFooter: { prev: false, next: false },
    notFound: { title: LOST, quote: '', linkLabel: LOST_HOME, linkText: LOST_HOME },
    sidebar: [...new Set(topics.map((t) => t.section))].map((section) => ({
      text: section,
      items: topics.filter((t) => t.section === section).map((t) => ({ text: t.title, link: t.id === 'index' ? '/' : `/${t.id}` })),
    })),
  },
});
