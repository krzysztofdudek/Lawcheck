import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DOCS_HOME, DOCS_PATH, HOME, oldNameProblems } from './theme/address.mjs';
import { dataProblems } from './theme/article.mjs';
import { barsProblems, toolBar } from './theme/bars.mjs';
import { cardProblems, metaOf, pngProblems, twitterProblems } from './theme/card.mjs';
import { addedOn, changedOn, sitemapProblems } from './theme/dates.mjs';
import { lostPageProblems } from './theme/lost.mjs';
import { authorProblems, iconFileProblems, iconLinkProblems, jsonLdOf, personProblems, SOFTWARE_ID } from './theme/seo.mjs';
import { visitProblems } from './theme/visits.mjs';

export function problems(dir, card) {
  const out = pngProblems(readFileSync(card));
  const pages = readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.html'))
    .filter((name) => readFileSync(join(dir, name), 'utf8').includes('<meta property="og:url"'));
  if (pages.length === 0) out.push(`${dir} has no page with an og:url`);
  for (const name of pages) out.push(...cardProblems(readFileSync(join(dir, name), 'utf8'), name));
  return out;
}

const SUFFIX = ' | Lawcheck docs';

// Every file of the built documentation a reader or a search engine gets. The released entries of the changelog are history, and vercel.json is not served.
export function namedProblems(dir) {
  const readable = (name) => /\.(?:html|js|txt|xml|json|svg)$/.test(name) && !/changelog|^vercel\.json$/.test(name);
  const served = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(readable);
  return served.flatMap((name) => oldNameProblems(readFileSync(join(dir, name), 'utf8'), name));
}

export function articleProblems(html, page) {
  const { nodes, problems: out } = jsonLdOf(html, page);
  if (out.length > 0) return out;
  const url = /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1];
  const site = `${DOCS_HOME}/#website`;
  const website = nodes.find((node) => node['@type'] === 'WebSite');
  const article = nodes.find((node) => node['@type'] === 'TechArticle');
  if (website === undefined || website['@id'] !== site) out.push(`${page}: the WebSite of the JSON-LD has the @id ${JSON.stringify(website?.['@id'])}, not ${site}`);
  if (article === undefined) return [...out, `${page}: the JSON-LD has no TechArticle`];
  const expected = {
    headline: (metaOf(html, 'property', 'og:title')[0] ?? '').replace(SUFFIX, ''),
    description: metaOf(html, 'name', 'description')[0],
    url,
    inLanguage: /<html lang="([^"]*)"/.exec(html)?.[1],
  };
  for (const [key, value] of Object.entries(expected)) {
    if (!value || article[key] !== value) out.push(`${page}: the TechArticle's ${key} is ${JSON.stringify(article[key])}, not ${JSON.stringify(value)}`);
  }
  if (article.isPartOf?.['@id'] !== site) out.push(`${page}: the TechArticle is not part of the WebSite`);
  if (article.about?.['@id'] !== SOFTWARE_ID) out.push(`${page}: the TechArticle is not about ${SOFTWARE_ID}`);
  out.push(...personProblems(article.author, `${page}: the TechArticle`));
  return out;
}

export function llmsProblems(text, pages) {
  if (text === null) return ['llms.txt is missing'];
  const lines = text.split('\n');
  return pages.filter((page) => !lines.includes(`- [${page.title}](${page.url}): ${page.description}`)).map((page) => `llms.txt does not list ${page.file} with its title, address and description`);
}

// A page under `base` is read at its own address and at the one without a slash, so each link is whole: from the root under `base`, a whole other host, or a place on the page.
export function addressProblems(html, page, base = '') {
  const addresses = [...html.matchAll(/<(?:a|link|script|img)\b[^>]*?\s(?:href|src)="([^"]*)"/g)].map((match) => match[1]);
  const whole = (address) => /^(?:[a-z]+:|#|\/(?!\/))/.test(address);
  const under = (address) => !address.startsWith('/') || address === base || address.startsWith(`${base}/`);
  const leaving = [...new Set(addresses)].filter((address) => !whole(address) || !under(address));
  // The script of a page opens each link to its own host itself and knows only the documentation, unless the link has a target.
  const own = `href="${new URL(DOCS_HOME).origin}`;
  const links = [...html.matchAll(/<a\b[^>]*>/g)].map(([tag]) => tag);
  const caught = links.filter((tag) => tag.includes(own) && !/\starget="/.test(tag));
  return [
    ...leaving.map((address) => `${page} names ${address}, which leaves ${base || 'the root'}`),
    ...caught.map((tag) => `${page} has ${tag} without a target, so the script of the page keeps the reader in the documentation`),
  ];
}

// The tool bar of the documentation is the bar of VitePress: the name leads to the page of the tool, and "Docs" carries the mark.
function barLinkProblems(html, file) {
  const current = file === 'index.html' ? 'page' : 'true';
  const out = [];
  if (!new RegExp(`<a class="title" href="${HOME}"[^>]* target="_self"`).test(html)) out.push(`${file}: the name in the bar does not lead to ${HOME}`);
  const docs = new RegExp(`<a class="VPLink link[^"]*VPNavBarMenuLink[^"]*" aria-current="${current}" href="${DOCS_HOME}" target="_self"`);
  if (!docs.test(html)) out.push(`${file}: the bar has no link "Docs" to ${DOCS_HOME} marked ${current}`);
  return out;
}

// `dir` holds the pages of the documentation and its 404.html.
export function sharedBarsProblems(dir, topics) {
  const pages = topics.map(({ id }) => (id === 'index' ? 'index.html' : `${id}.html`));
  const found = pages.flatMap((file) => {
    const html = readIn(dir, file) ?? '';
    return [...barsProblems(html, file), ...barLinkProblems(html, file)];
  });
  return [...found, ...barsProblems(readIn(dir, '404.html') ?? '', '404.html', toolBar('docs', 'true'))];
}

const readIn = (dir, name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : null);

// `dir` holds the pages, which lie under DOCS_PATH on the host.
export function siteProblems(dir, topics, dates, { added = new Map() } = {}) {
  const out = [...iconFileProblems(dir), ...lostPageProblems(readIn(dir, '404.html'), `${DOCS_PATH}/`)];
  const pages = [];
  for (const topic of topics) {
    const file = topic.id === 'index' ? 'index.html' : `${topic.id}.html`;
    if (!existsSync(join(dir, file))) {
      out.push(`${file} is missing, and docs/topics.json lists the page ${topic.id}`);
      continue;
    }
    const html = readFileSync(join(dir, file), 'utf8');
    out.push(...iconLinkProblems(html, file, DOCS_PATH), ...twitterProblems(html, file), ...visitProblems(html, file));
    out.push(...authorProblems(html, file), ...articleProblems(html, file), ...addressProblems(html, file, DOCS_PATH));
    const source = `docs/${topic.id}.md`;
    out.push(...dataProblems(html, file, { published: added.get(source), changed: dates.get(source) }));
    const url = /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1];
    pages.push({ file, title: metaOf(html, 'property', 'og:title')[0]?.replace(SUFFIX, ''), url, source, description: metaOf(html, 'name', 'description')[0] });
  }
  out.push(...visitProblems(readIn(dir, '404.html') ?? '', '404.html'));
  out.push(...llmsProblems(readIn(dir, 'llms.txt'), pages), ...sitemapProblems(readIn(dir, 'sitemap.xml'), pages, dates));
  return out;
}

// The root of the host holds only what it answers itself: the page for a missing address, and a robots.txt that names no sitemap.
export function rootProblems(dir) {
  const missing = readIn(dir, '404.html');
  const out = [...lostPageProblems(missing, `${DOCS_PATH}/`), ...visitProblems(missing ?? '', '404.html')];
  const robots = readIn(dir, 'robots.txt');
  if (robots === null || /^Sitemap:/m.test(robots)) out.push('robots.txt at the root is missing or names a sitemap, and /sitemap.xml redirects');
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, card] = process.argv.slice(2);
  if (!existsSync(dir) || !existsSync(card)) throw new Error(`usage: node site/check-docs-card.mjs <built docs folder> <og.png>`);
  const topics = JSON.parse(readFileSync(fileURLToPath(new URL('../docs/topics.json', import.meta.url)), 'utf8'));
  const repository = fileURLToPath(new URL('../', import.meta.url));
  const dates = changedOn(repository, 'docs');
  const added = addedOn(repository, 'docs');
  const pages = join(dir, DOCS_PATH);
  const inner = [...siteProblems(pages, topics, dates, { added }), ...sharedBarsProblems(pages, topics)];
  const under = inner.map((problem) => `${DOCS_PATH.slice(1)}/${problem}`);
  const found = [...problems(dir, card), ...namedProblems(dir), ...rootProblems(dir), ...under];
  if (found.length > 0) {
    console.log(`docs card: FAIL  ${found.length} problems in ${dir}`);
    for (const problem of found) console.log(`  ${problem}`);
    process.exit(1);
  }
  console.log(`docs card: PASS  every page of ${dir} with an og:url names the card, and ${card} is a valid card; under ${DOCS_PATH}, every page of docs/topics.json links the icons drawn from brand/icon.svg, carries the X card fields, JSON-LD of its article with the dates of git and the steps the page shows, and the author's link in the footer, and llms.txt lists it; 404.html holds its text without a script; every page counts its visit on the hosts of the two sites and on no other; and sitemap.xml gives ${dates.size === 0 ? 'no dates, because this clone does not hold the history of docs/' : 'each page the day it last changed'}`);
}
