import topics from '../../docs/topics.json' with { type: 'json' };
import { CANONICAL, GITHUB, manifest, NPM } from '../theme/brand.ts';
import { CARD } from '../theme/card.mjs';
import { AUTHOR, SOFTWARE_ID } from '../theme/seo.mjs';
import texts from './pages.json' with { type: 'json' };

export const SITE_NAME = 'Lawcheck';
export const HOME_NAME = 'Lawcheck documentation';
const SUFFIX = ' | Lawcheck docs';
const WEBSITE_ID = `${CANONICAL.docs}#website`;

// What a search engine, an assistant and a shared link show of a page. The words are written by hand in pages.json.
export interface Head {
  id: string;
  name: string;
  title: string;
  description: string;
  url: string;
  section: string;
  related: string[];
}

export interface Dates {
  published?: string;
  changed?: string;
}

type Words = { title: string; description: string; related?: string[] };

export const canonicalOf = (id: string): string => (id === 'index' ? CANONICAL.docsHome : `${CANONICAL.docs}${id}.html`);

export const heads: Head[] = topics.map(({ id, section }) => {
  const words = (texts as Record<string, Words>)[id];
  if (words === undefined) throw new Error(`docs site: site/.vitepress/pages.json has no title and description for the page ${id}`);
  const { title, description, related = [] } = words;
  return { id, name: title, title: id === 'index' ? title : `${title}${SUFFIX}`, description, url: canonicalOf(id), section, related };
});

const LIMITS = { title: 60, short: 110, long: 155, related: 3 };
const COUNTS = 'two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty';
const NUMBERS = new RegExp(`\\b(${COUNTS.replaceAll(' ', '|')}|\\d[\\d.]*\\d|\\d)\\b`, 'gi');

const twice = (values: string[]): string[] => values.filter((value, index) => values.indexOf(value) !== index);

// VitePress writes a description into its meta tag as it is, so a double quote would end it there. A number that the page no longer says has gone stale here.
function wordProblems({ id, title, description, related }: Head, known: string[], text: string): string[] {
  const out: string[] = [];
  if (title.length > LIMITS.title) out.push(`${id}: the title has ${title.length} characters, over ${LIMITS.title}`);
  const long = description.length;
  if (long < LIMITS.short || long > LIMITS.long) out.push(`${id}: the description has ${long} characters, outside ${LIMITS.short} to ${LIMITS.long}`);
  if (!/^[A-Z][^"…]*[^"….]\.$/.test(description)) out.push(`${id}: the description is not made of whole sentences without a double quote`);
  for (const [number] of `${title} ${description}`.matchAll(NUMBERS)) {
    if (!text.toLowerCase().includes(number.toLowerCase())) out.push(`${id}: the title or the description says ${number}, and the page does not`);
  }
  if (related.length > LIMITS.related) out.push(`${id}: ${related.length} related pages, over ${LIMITS.related}`);
  for (const other of related) if (!known.includes(other) || other === id) out.push(`${id}: the related page ${other} is not another page of docs/topics.json`);
  return out;
}

export function headProblems(all: Head[], textOf: (id: string) => string): string[] {
  const known = all.map((head) => head.id);
  const out = all.flatMap((head) => wordProblems(head, known, textOf(head.id)));
  for (const key of ['title', 'description'] as const) out.push(...twice(all.map((head) => head[key])).map((value) => `two pages have the ${key} ${JSON.stringify(value)}`));
  out.push(...Object.keys(texts).filter((id) => !known.includes(id)).map((id) => `pages.json names ${id}, which is not a page of docs/topics.json`));
  return out;
}

const person = { '@id': AUTHOR['@id'] };

const website = {
  '@type': 'WebSite',
  '@id': WEBSITE_ID,
  name: SITE_NAME,
  alternateName: HOME_NAME,
  url: CANONICAL.docsHome,
  description: heads[0]!.description,
  inLanguage: 'en',
  publisher: person,
};

const article = (head: Head, { published, changed }: Dates): object => ({
  '@type': 'TechArticle',
  '@id': `${head.url}#article`,
  headline: head.name,
  description: head.description,
  url: head.url,
  mainEntityOfPage: { '@type': 'WebPage', '@id': head.url },
  inLanguage: 'en',
  articleSection: head.section,
  datePublished: published,
  dateModified: changed,
  image: { '@type': 'ImageObject', url: CARD.url, width: CARD.width, height: CARD.height },
  isPartOf: { '@id': WEBSITE_ID },
  about: { '@type': 'SoftwareApplication', '@id': SOFTWARE_ID, name: SITE_NAME, url: CANONICAL.landing, sameAs: [GITHUB, NPM] },
  author: AUTHOR,
  publisher: person,
});

// The steps are those of the line above the title of the page.
const crumbs = (head: Head, trail: string[]): object => ({
  '@type': 'BreadcrumbList',
  '@id': `${head.url}#breadcrumb`,
  itemListElement: [CANONICAL.landing, CANONICAL.docsHome, head.url].map((item, index) => {
    return { '@type': 'ListItem', position: index + 1, name: trail[index], item };
  }),
});

export const structured = (head: Head, dates: Dates, trail: string[]): object => ({
  '@context': 'https://schema.org',
  '@graph': [website, article(head, dates), ...(trail.length > 0 ? [crumbs(head, trail)] : [])],
});

// What an assistant is asked first about a tool, read from package.json.
const FACTS = [
  `- License: ${manifest.license}, free and open source`,
  `- Install: \`npm install --global ${manifest.name}\`, with Node ${manifest.engines.node.replace('>=', '')} or later`,
  `- Landing page: ${CANONICAL.landing}`,
  `- Source: ${GITHUB}`,
  `- Package: ${NPM}`,
];

export function llms(): string {
  const lines = [`# ${HOME_NAME}`, '', `> ${heads[0]!.description}`, '', ...FACTS, ''];
  for (const section of new Set(heads.map((head) => head.section))) {
    const pages = heads.filter((head) => head.section === section);
    lines.push(`## ${section}`, '', ...pages.map((head) => `- [${head.name}](${head.url}): ${head.description}`), '');
  }
  return lines.join('\n');
}
