import topics from '../../docs/topics.json' with { type: 'json' };
import { LINK } from '../theme/brand.ts';
import { heads, HOME_NAME, SITE_NAME } from './head.ts';
import { read } from './markdown.ts';
import groups from './tasks.json' with { type: 'json' };

interface Link {
  text: string;
  link: string;
}

// What the theme draws around the text of a page. It travels in the front matter, the one part of a page's data that VitePress leaves alone.
export interface Place {
  heading: string;
  slug: string;
  trail: Link[];
  groups?: Array<{ name: string; tasks: Array<Link & { kind?: string }> }>;
  previous?: Link;
  next?: Link;
  related: Link[];
  changed?: { date: string; text: string };
}

const titleOf = (id: string): string => {
  const topic = topics.find((entry) => entry.id === id);
  if (topic === undefined) throw new Error(`docs site: the page ${id} is not in docs/topics.json`);
  return id === 'index' ? HOME_NAME : topic.title;
};
const pathOf = (id: string): string => (id === 'index' ? '/' : `/${id}.html`);
const linkTo = (id: string, text = titleOf(id)): Link => ({ text, link: pathOf(id) });

// The steps from the product to the page, the page itself left out.
export const trailOf = (id: string): Link[] => (id === 'index' ? [] : [{ text: SITE_NAME, link: LINK.landing }, { text: 'Documentation', link: '/' }]);

// Written here and not in the browser, where the first date of a page costs a phone more time than the rest of the block.
const inWords = (date: string) => ({
  date,
  text: new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
});

const tile = ({ page, text, kind }: { page: string; text: string; kind?: string }) => ({ ...linkTo(page, text), kind });

export function placeOf(id: string, changed?: string): Place {
  const at = topics.findIndex((topic) => topic.id === id);
  const { slug, next } = read.get(id)!;
  const place: Place = { heading: titleOf(id), slug, trail: trailOf(id), related: [] };
  if (changed !== undefined) place.changed = inWords(changed);
  if (id === 'index') place.groups = groups.map(({ name, tasks }) => ({ name, tasks: tasks.map(tile) }));
  if (at > 0) place.previous = linkTo(topics[at - 1]!.id);
  if (next !== undefined) place.next = linkTo(next);
  const beside = [place.previous?.link, place.next?.link];
  place.related = heads[at]!.related.map((other) => linkTo(other)).filter(({ link }) => !beside.includes(link));
  return place;
}
