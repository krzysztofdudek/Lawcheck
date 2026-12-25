import { createRequire } from 'node:module';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { defineConfig, type HeadConfig } from 'vitepress';
import type { Plugin } from 'vite';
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
  tokens,
  viteShared,
} from '../theme/brand.ts';
import { cardHead, twitterHead } from '../theme/card.mjs';
import { addedOn, changedOn } from '../theme/dates.mjs';
import { chapterOf } from '../theme/film.ts';
import { lostPage } from '../theme/lost.mjs';
import { AUTHOR, copyIcons, iconHead, jsonLdText } from '../theme/seo.mjs';
import { heads, headProblems, llms, SITE_NAME, structured, type Dates, type Head } from './head.ts';
import { dressMarkdown, pageId, read } from './markdown.ts';
import { placeOf, type Place } from './place.ts';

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

// The default theme sets each sidebar group's name in an h2, and the sidebar comes before the page in the document, so the first heading of a page would be the group's name and not its h1.
// It also fills the list "On this page" in the browser only, so the words of that list are missing from the HTML that a reader without scripts gets; the list starts from the h2 of the page instead.
// Its <main> holds the text alone, and here the title of the page stands in the band above the text, so <main> takes in the band.
const THEME_PATCHES: Array<{ file: RegExp; from: RegExp; to: string }> = [
  {
    file: /[\\/]VPSidebarItem\.vue$/,
    from: /const textTag = computed\(\(\) => \{[\s\S]*?\n\}\)\n/,
    to: "const textTag = computed(() => 'p')\n",
  },
  {
    file: /[\\/]VPDocAsideOutline\.vue$/,
    from: /const \{ frontmatter, theme \} = useData\(\)\n\nconst headers = shallowRef<MenuItem\[\]>\(\[\]\)\n/,
    to: "const { frontmatter, page, theme } = useData()\n\nconst headers = shallowRef<MenuItem[]>(page.value.headers.filter((h) => h.level === 2).map(({ title, link }) => ({ title, link, level: 2 })) as MenuItem[])\n",
  },
  { file: /[\\/]VPDoc\.vue$/, from: /<div\n {4}class="VPDoc"/, to: '<main\n    class="VPDoc"' },
  { file: /[\\/]VPDoc\.vue$/, from: /<main class="main">([\s\S]*?)<\/main>/, to: '<div class="main">$1</div>' },
  { file: /[\\/]VPDoc\.vue$/, from: /(<slot name="doc-bottom" \/>\n) {2}<\/div>/, to: '$1  </main>' },
];

function themeWithoutScriptOnlyWords(): Plugin {
  return {
    name: 'lawcheck-theme-without-script-only-words',
    enforce: 'pre',
    transform(code, id) {
      const patches = THEME_PATCHES.filter((p) => p.file.test(id));
      if (patches.length === 0) return;
      return patches.reduce((text, { from, to }) => {
        if (!from.test(text)) throw new Error(`docs site: ${id} no longer reads the way site/.vitepress/config.ts expects`);
        return text.replace(from, to);
      }, code);
    },
  };
}

// The site was dark before it took the look of the landing page, and it wrote that into the browser of every visitor, who had chosen nothing. That word goes once, so that they see the light page first too.
const FORGET_OLD_LOOK = 'try{if(!localStorage.getItem("lawcheck-look")){localStorage.removeItem("vitepress-theme-appearance");localStorage.setItem("lawcheck-look","poster")}}catch{}';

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
  base: '/',
  lang: 'en',
  title: 'Lawcheck',
  titleTemplate: ':title | Lawcheck docs',
  description: manifest.description,
  // The page of the program is light, so these pages are light until a reader turns the switch, whatever the system prefers.
  appearance: { initialValue: 'light' },
  sitemap: {
    hostname: CANONICAL.docs,
    lastmodDateOnly: true,
    transformItems: (items) => items.map((item) => ({ ...item, lastmod: datesOf(idOf(item.url)).changed })),
  },
  markdown: { theme: codeThemeOfBrand, config: dressMarkdown },
  head: [
    ...iconHead(),
    ['meta', { name: 'theme-color', content: tokens.colors.poster.paper }],
    ['script', {}, FORGET_OLD_LOOK],
  ],
  vite: {
    ...viteShared,
    plugins: [themeWithoutScriptOnlyWords(), brandStyles()],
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
  buildEnd(site) {
    const problems = headProblems(heads, textOf);
    for (const name of readdirSync(site.outDir, { recursive: true, encoding: 'utf8' }).filter((path) => path.endsWith('.html') && path !== '404.html')) {
      const html = readFileSync(join(site.outDir, name), 'utf8');
      if (/<(h[1-6])[\s>]/.exec(html)?.[1] !== 'h1') problems.push(`${name}: the first heading is not the h1`);
      for (const tag of ['main', 'footer']) if ((html.match(new RegExp(`<${tag}[\\s>]`, 'g')) ?? []).length !== 1) problems.push(`${name}: the page has not exactly one ${tag}`);
    }
    if (problems.length > 0) throw new Error(`docs site: the head of a page is wrong\n${problems.join('\n')}`);
    const lost = join(site.outDir, '404.html');
    const links = [{ href: '/', text: LOST_HOME }, { href: LINK.landing, text: 'lawcheck.dev' }, { href: GITHUB, text: 'GitHub' }];
    const foot = /<footer[^]*?<\/footer>/.exec(readFileSync(join(site.outDir, 'index.html'), 'utf8'))![0];
    writeFileSync(lost, lostPage(readFileSync(lost, 'utf8'), { brand: 'Lawcheck', heading: LOST, text: 'Its address may have changed. The menu of the home page lists every page.', links, foot }));
    copyIcons(site.outDir);
    dropEmptyIcons(site.outDir);
    writeFileSync(join(site.outDir, 'llms.txt'), llms());
    writeFileSync(join(site.outDir, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${CANONICAL.docs}sitemap.xml\n`);
  },
  themeConfig: {
    siteTitle: false,
    grounds: { light: tokens.colors.poster.paper, dark: tokens.colors.poster.night },
    foot: {
      author: AUTHOR,
      version: BRAND,
      links: [
        { text: 'lawcheck.dev', link: LINK.landing },
        { text: 'GitHub', link: GITHUB },
        { text: 'Report a problem', link: `${GITHUB}/issues` },
        { text: 'npm', link: NPM },
        { text: 'Changelog', link: '/changelog.html' },
      ],
    },
    nav: [
      { text: 'lawcheck.dev', link: LINK.landing, target: '_self', rel: '' },
      { text: 'GitHub', link: GITHUB },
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
