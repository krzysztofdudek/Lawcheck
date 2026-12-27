// The checks of what a page of the documentation tells a search engine in data, against what the page shows a reader and what git says about its file.
import { HOME } from './address.mjs';
import { CARD, metaOf } from './card.mjs';
import { AUTHOR, jsonLdOf } from './seo.mjs';

const NAME = 'Lawcheck';
const OTHER_NAME = 'Lawcheck documentation';

const say = (value) => (value === undefined ? 'missing' : JSON.stringify(value));

function differing(node, expected, where) {
  const wrong = Object.keys(expected).filter((key) => say(node?.[key]) !== say(expected[key]));
  return wrong.map((key) => `${where}'s ${key} is ${say(node?.[key])}, not ${say(expected[key])}`);
}

const words = (html) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();

// The line above the title of the page: each step with its address, and the page itself without one.
export function shownTrail(html) {
  const nav = /<nav\b[^>]*aria-label="Breadcrumb"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? '';
  const steps = [...nav.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => match[1]);
  return steps.map((step) => ({ name: words(step), href: /<a\b[^>]*href="([^"]*)"/.exec(step)?.[1] }));
}

// `base` is the path the built page lies under, which its links carry and the addresses of its data do not.
function crumbProblems(html, page, list, { url, base }) {
  const rooted = (href) => (base !== '' && href.startsWith(`${base}/`) ? href.slice(base.length) : href);
  const shown = shownTrail(html).map(({ name, href }) => ({ name, item: new URL(href === undefined ? url : rooted(href), url).href }));
  const told = (list?.itemListElement ?? []).map(({ name, item }) => ({ name, item }));
  return JSON.stringify(shown) === JSON.stringify(told) ? [] : [`${page}: the BreadcrumbList says ${JSON.stringify(told)}, and the page shows ${JSON.stringify(shown)}`];
}

// A clone without the history has no dates, and then the page gives none.
export function dataProblems(html, page, { published, changed } = {}, base = '') {
  const { nodes, problems: out } = jsonLdOf(html, page);
  if (out.length > 0) return out;
  const nodeOf = (type) => nodes.find((node) => node['@type'] === type);
  const url = /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1] ?? '';
  const home = new URL(url).pathname === '/';
  const website = { name: NAME, alternateName: OTHER_NAME, publisher: { '@id': AUTHOR['@id'] } };
  const article = {
    '@id': `${url}#article`,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    datePublished: published,
    dateModified: changed,
    image: { '@type': 'ImageObject', url: CARD.url, width: CARD.width, height: CARD.height },
    publisher: { '@id': AUTHOR['@id'] },
  };
  out.push(...differing(nodeOf('WebSite'), website, `${page}: the WebSite`), ...differing(nodeOf('TechArticle'), article, `${page}: the TechArticle`));
  if (metaOf(html, 'property', 'og:site_name')[0] !== NAME) out.push(`${page}: og:site_name is not ${NAME}`);
  const day = /<time\b[^>]*datetime="([^"]*)"/.exec(html)?.[1];
  if (day !== changed) out.push(`${page}: the page says it changed on ${say(day)}, and git says ${say(changed)}`);
  out.push(...crumbProblems(html, page, nodeOf('BreadcrumbList'), { url, base }));
  if (!home && shownTrail(html)[0]?.href !== HOME) out.push(`${page}: the first step above the title does not lead to ${HOME}`);
  return out;
}
