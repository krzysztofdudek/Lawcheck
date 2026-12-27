import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DOCS_HOME, HOME, oldNameProblems, PATH } from '../theme/address.mjs';
import { barsProblems, toolBar } from '../theme/bars.mjs';
import { cardProblems, pngProblems, twitterProblems } from '../theme/card.mjs';
import { lostPageProblems } from '../theme/lost.mjs';
import { AUTHOR, authorProblems, iconFileProblems, iconLinkProblems } from '../theme/seo.mjs';
import { visitProblems } from '../theme/visits.mjs';
import { graphProblems, llmsProblems } from './check-data.mjs';
import { dated, dateProblems, plain } from './words.mjs';

const metaOf = (html, attribute, name) => [...html.matchAll(new RegExp(`<meta ${attribute}="${name}" content="([^"]*)"`, 'g'))].map((match) => match[1]);
const count = (html, pattern) => (html.match(pattern) ?? []).length;
const decode = (text) => text.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// The docs site plays a chapter from film/ under PATH; a page it built before reads film/ of the host.
function chapterFileProblems(dir, { page, files }) {
  const wanted = ['', `${PATH.slice(1)}/`].flatMap((under) => Object.values(files).map((file) => `${under}film/${file.name}`));
  return wanted.filter((path) => !existsSync(join(dir, path))).map((path) => `${path} of the chapter ${page} is missing`);
}

// The chapters of the tutorial are the ones film/published.json lists, or chapters.json of the folder LAWCHECK_FILM_DIR names; the section #tutorial stands in the page when there is at least one, and not at all when there is none. The docs site plays each chapter from this host, so every file of a chapter is served here.
export function tutorialProblems(index, dir, chapters) {
  const out = [];
  const sections = count(index, /<section\b[^>]*\bid="tutorial"/g);
  const cards = [...index.matchAll(/<a id="tutorial-([^"]+)"/g)].map((match) => match[1]);
  if (chapters.length === 0) {
    if (sections > 0 || cards.length > 0) out.push('index.html shows the tutorial, and film/published.json lists no chapter');
    return out;
  }
  if (sections !== 1) out.push(`index.html has ${sections} sections with the id tutorial, not one`);
  const pages = chapters.map((chapter) => chapter.page);
  if (cards.join() !== pages.join()) out.push(`the tutorial shows the chapters [${cards.join(', ')}], and film/published.json lists [${pages.join(', ')}]`);
  for (const chapter of chapters) {
    out.push(...chapterFileProblems(dir, chapter));
    const card = new RegExp(`<a id="tutorial-${chapter.page}"[^>]*>[\\s\\S]*?</a>`).exec(index)?.[0] ?? '';
    if (!new RegExp(`^<a id="tutorial-${chapter.page}"[^>]*\\bhref="[^"]*/${chapter.page}\\.html"`).test(card)) out.push(`the card of the chapter ${chapter.page} has no link to its page`);
    const still = /<img\b[^>]*>/.exec(card)?.[0] ?? '';
    if (!still.includes(`src="${PATH}/film/${chapter.files.jpg.name}"`)) out.push(`the card of the chapter ${chapter.page} does not show ${PATH}/film/${chapter.files.jpg.name}`);
    else if (!still.includes('loading="lazy"')) out.push(`the still of the chapter ${chapter.page} loads before it is scrolled to`);
  }
  if (/<(?:video|source|track)\b[^>]*\/film\//.test(index)) out.push('index.html loads a video or a track of a chapter');
  return out;
}

const EMBEDDED = /<(?:script|img|source|iframe)\b[^>]*\bsrc="([^"]+)"/g;
const LINKED = /<link rel="(?:stylesheet|preload|modulepreload|icon|apple-touch-icon)"[^>]*\bhref="([^"]+)"/g;

const loadedBy = (html) => [EMBEDDED, LINKED].flatMap((pattern) => [...html.matchAll(pattern)].map((match) => match[1]));
const isElsewhere = (address) => /^(?:https?:)?\/\//.test(address);

// What a browser asks for on its own: each address in the page and in its stylesheets lies in the folder, and none is on another host.
export function loadProblems(dir, name) {
  const html = readIn(dir, name);
  if (html === null) return [];
  const out = [];
  for (const address of new Set(loadedBy(html))) {
    if (isElsewhere(address)) out.push(`${name} loads ${address} from another host`);
    else if (!existsSync(join(dir, address))) out.push(`${name} loads ${address}, and there is no such file`);
  }
  if (/\{\{[\w:-]+\}\}/.test(html)) out.push(`${name} has a place that the build did not fill`);
  return out;
}

const fileOf = (dir, path, address) => join(address.startsWith('/') ? dir : dirname(join(dir, path)), address);

function sheetProblems(dir) {
  const out = [];
  for (const { path, text } of sheetsOf(dir)) {
    for (const [, address] of text.matchAll(/(?:url\(\s*|@import\s+(?=['"]))['"]?([^'")\s]+)/g)) {
      if (isElsewhere(address)) out.push(`${path} loads ${address} from another host`);
      else if (!address.startsWith('data:') && !existsSync(fileOf(dir, path, address))) out.push(`${path} loads ${address}, and there is no such file`);
    }
  }
  return out;
}

// A search engine and a screen reader get the sentence of the headline without the crossed-out word, which only the styles write.
const HEADLINE = 'Your AI agent must follow your rules.';

// Whatever a script does on the page only adds to it: each command stands as text beside its button, and each agent of the choice has its commands.
export function openProblems(index) {
  const out = [];
  const main = /<main id="main"[^>]*>([\s\S]*)<\/main>/.exec(index);
  if (main === null) return ['index.html has no main#main'];
  const headline = plain(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(main[1])?.[1] ?? '');
  if (headline !== HEADLINE) out.push(`the h1 reads "${headline}", not "${HEADLINE}"`);
  if (/<[a-z][^>]*\shidden[\s>=]/.test(index)) out.push('index.html hides a part from a reader without JavaScript');
  const copies = count(index, /<button\b[^>]*\bdata-copy\b/g);
  const beside = count(index, /<pre><code>(?:(?!<\/pre>)[\s\S])+<\/code><\/pre><button type="button" data-copy\b/g);
  if (copies === 0 || copies !== beside) out.push(`${copies - beside} of ${copies} copy buttons have no command beside them`);
  const agents = [...index.matchAll(/<label for="agent-\d+">([^<]+)<\/label>/g)].map((match) => match[1]);
  for (const agent of agents) if (!index.includes(`<div class="tab" data-for="${agent}">`)) out.push(`the choice ${agent} has no commands`);
  return out;
}

const readIn = (dir, name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : null);

function titleProblems(index) {
  const out = [];
  if (count(index, /<h1[\s>]/g) !== 1) out.push(`index.html has ${count(index, /<h1[\s>]/g)} h1 elements, not one`);
  const title = decode(/<title>([^<]*)<\/title>/.exec(index)?.[1] ?? '');
  const named = /^Lawcheck\b/.test(title) && /your AI agent must follow your rules/i.test(title);
  if (!named || title.length > 60) out.push(`the title "${title}" does not start with Lawcheck, lacks the category or is over 60 characters`);
  const description = decode(metaOf(index, 'name', 'description')[0] ?? '');
  if (description.length < 70 || description.length > 160) out.push(`the description has ${description.length} characters, outside 70 to 160`);
  return out;
}

function addressProblems(index) {
  const out = [];
  const canonical = [...index.matchAll(/<link rel="canonical" href="([^"]*)"/g)].map((match) => match[1]);
  if (canonical.length !== 1 || canonical[0] !== HOME) out.push(`the canonical address is ${JSON.stringify(canonical)}, not ${HOME} once`);
  for (const property of ['og:title', 'og:description', 'og:type', 'og:site_name', 'og:url']) {
    if (metaOf(index, 'property', property).length !== 1) out.push(`${property} is not there once`);
  }
  if (metaOf(index, 'property', 'og:url')[0] !== HOME) out.push(`og:url is not ${HOME}`);
  return out;
}

function cardFileProblems(dir) {
  const card = existsSync(join(dir, 'og.png')) ? readFileSync(join(dir, 'og.png')) : null;
  return card === null ? ['og.png is missing'] : pngProblems(card);
}

const filesIn = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split(sep).join('/'));

function sheetsOf(dir) {
  const own = [...(readIn(dir, 'index.html') ?? '').matchAll(/<style>([\s\S]*?)<\/style>/g)].map((match) => ({ path: 'index.html', text: match[1] }));
  if (!existsSync(join(dir, 'assets'))) return own;
  const files = filesIn(join(dir, 'assets')).filter((name) => name.endsWith('.css'));
  return [...own, ...files.map((name) => ({ path: `assets/${name}`, text: readIn(dir, `assets/${name}`) }))];
}

function structuredProblems(block, version) {
  const out = [];
  try {
    const graph = JSON.parse(block)['@graph'] ?? [];
    const types = graph.map((node) => node['@type']);
    const both = types.includes('WebSite') && types.includes('SoftwareApplication');
    if (!both) out.push(`the JSON-LD has the types ${JSON.stringify(types)}, without WebSite or SoftwareApplication`);
    const application = graph.find((node) => node['@type'] === 'SoftwareApplication') ?? {};
    if (application.softwareVersion !== version) out.push(`the JSON-LD names the version ${application.softwareVersion}, not ${version}`);
    if (/aggregateRating|"review"/.test(block)) out.push('the JSON-LD holds a rating or a review');
  } catch (error) {
    out.push(`the JSON-LD does not parse: ${error.message}`);
  }
  return out;
}

function versionProblems(index, version) {
  const out = [];
  if (!index.includes(`>${version}<`)) out.push(`index.html does not show the version ${version}`);
  const blocks = [...index.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => match[1]);
  if (blocks.length !== 1) out.push(`index.html has ${blocks.length} JSON-LD blocks, not one`);
  else out.push(...structuredProblems(blocks[0], version));
  return out;
}

function hostProblems(dir) {
  const out = [];
  const robots = readIn(dir, 'robots.txt');
  if (robots === null || /^Sitemap:/m.test(robots)) out.push('robots.txt is missing or names a sitemap, and /sitemap.xml redirects');
  if (readIn(dir, 'sitemap.xml') !== null) out.push('sitemap.xml lies at the root, where it redirects');
  const under = `${PATH.slice(1)}/sitemap.xml`;
  if (!(readIn(dir, under) ?? '').includes(`<loc>${HOME}</loc>`)) out.push(`${under} is missing or does not list ${HOME}`);
  try {
    const vercel = JSON.parse(readIn(dir, 'vercel.json') ?? '');
    const docs = vercel.redirects?.some((redirect) => redirect.destination?.startsWith(DOCS_HOME));
    if (!docs) out.push(`vercel.json has no redirect to ${DOCS_HOME}`);
    if (!vercel.redirects?.some((redirect) => redirect.source === '/sitemap.xml' && redirect.destination === `${HOME}/sitemap.xml`)) out.push('vercel.json has no redirect from /sitemap.xml');
    if (!vercel.redirects?.some((redirect) => redirect.source === '/' && redirect.destination === HOME)) out.push(`vercel.json has no redirect from / to ${HOME}`);
  } catch {
    out.push('vercel.json is missing or does not parse');
  }
  return out;
}

export function problems(dir, version, chapters = []) {
  const index = readIn(dir, 'index.html');
  if (index === null) return ['index.html is missing'];
  const out = [...titleProblems(index), ...addressProblems(index), ...cardProblems(index, 'index.html'), ...cardFileProblems(dir)];
  if (/noindex/i.test(index)) out.push('index.html says noindex');
  const robots = metaOf(index, 'name', 'robots');
  if (robots.length !== 1 || !robots[0].includes('max-image-preview:large')) out.push(`robots is ${JSON.stringify(robots)}, not once with a large preview of the picture`);
  out.push(...tutorialProblems(index, dir, chapters), ...openProblems(index), ...versionProblems(index, version));
  out.push(...lostPageProblems(readIn(dir, '404.html'), PATH), ...hostProblems(dir));
  out.push(...loadProblems(dir, 'index.html'), ...loadProblems(dir, '404.html'), ...sheetProblems(dir));
  return out;
}

// The day the words of the page last changed stands in words.json, and the structured data gives that day. A page with the chapters of a private folder is only looked at, never published.
export function dayProblems(index) {
  if (process.env.LAWCHECK_FILM_DIR) return [];
  const { date } = dated();
  const out = dateProblems(index, dated());
  if (!index.includes(`"dateModified":"${date}"`)) out.push(`the JSON-LD does not say that the page changed on ${date}`);
  return out;
}

const ADDRESSED = /(?:\b(?:href|src|srcset|poster)="|url\(\s*['"]?)(\/(?!\/)[^"')\s]*)/g;

const isOutside = (address) => address !== PATH && !address.startsWith(`${PATH}/`) && !address.startsWith(`${PATH}#`);

// chrisdudek.com serves the page at PATH and passes on only what lies under it, so an address of the page that starts elsewhere answers there with a page of that site.
export function pathProblems(dir, index) {
  const out = [];
  const copy = readIn(dir, `${PATH.slice(1)}/index.html`);
  if (copy !== index) out.push(`${PATH.slice(1)}/index.html is ${copy === null ? 'missing' : 'not index.html'}`);
  for (const file of ['llms.txt', 'og.png', 'story.png', 'story-tall.png']) if (!existsSync(join(dir, PATH, file))) out.push(`${PATH.slice(1)}/${file} is missing`);
  for (const name of ['index.html', '404.html']) {
    const addresses = [...(readIn(dir, name) ?? '').matchAll(ADDRESSED)].map((match) => match[1]);
    for (const address of new Set(addresses.filter(isOutside))) out.push(`${name} names ${address}, outside ${PATH}`);
  }
  return out;
}

// What the host serves to a reader and a search engine. vercel.json is not served, and names the old host to keep its addresses working.
function namedProblems(dir) {
  const served = ['index.html', '404.html', 'llms.txt', 'robots.txt', `${PATH.slice(1)}/sitemap.xml`];
  return served.flatMap((name) => oldNameProblems(readIn(dir, name) ?? '', name));
}

export function siteProblems(dir, facts) {
  const index = readIn(dir, 'index.html');
  if (index === null) return ['index.html is missing'];
  const icons = [...iconLinkProblems(index, 'index.html', PATH), ...iconFileProblems(dir), ...iconFileProblems(join(dir, PATH))];
  const page = [...twitterProblems(index, 'index.html'), ...authorProblems(index, 'index.html'), ...graphProblems(index)];
  const visits = [...visitProblems(index, 'index.html'), ...visitProblems(readIn(dir, '404.html') ?? '', '404.html')];
  const addresses = [...pathProblems(dir, index), ...namedProblems(dir)];
  return [...icons, ...addresses, ...page, ...visits, ...dayProblems(index), ...llmsProblems(readIn(dir, 'llms.txt'), facts)];
}

export function sharedBarsProblems(dir) {
  const pages = [['index.html', 'page'], ['404.html', 'true']];
  return pages.flatMap(([name, current]) => barsProblems(readIn(dir, name) ?? '', name, toolBar('tool', current)));
}

export const PHONE_WIDTHS = [320, 360, 390];

function ruleList(css) {
  const rules = [];
  const walk = (text, inside) => {
    let at = 0;
    while (at < text.length) {
      const open = text.indexOf('{', at);
      if (open === -1) break;
      let depth = 1;
      let end = open + 1;
      while (end < text.length && depth > 0) {
        if (text[end] === '{') depth++;
        else if (text[end] === '}') depth--;
        end++;
      }
      const head = text.slice(at, open).trim();
      const body = text.slice(open + 1, end - 1);
      if (head.startsWith('@media')) {
        const max = /max-width\s*:\s*(\d+)px/.exec(head);
        const min = /min-width\s*:\s*(\d+)px/.exec(head);
        walk(body, { max: Math.min(inside.max, max ? Number(max[1]) : Infinity), min: Math.max(inside.min, min ? Number(min[1]) : 0) });
      } else if (!head.startsWith('@')) rules.push({ selectors: head.split(',').map((selector) => selector.trim()), body, ...inside });
      at = end;
    }
  };
  walk(css.replace(/\/\*[\s\S]*?\*\//g, ''), { max: Infinity, min: 0 });
  return rules;
}

function trackCount(value) {
  let tracks = 0;
  let depth = 0;
  let word = false;
  for (const char of value.trim()) {
    if (char === '(') depth++;
    if (char === ')') depth--;
    if (/\s/.test(char) && depth === 0) word = false;
    else if (!word) {
      word = true;
      tracks++;
    }
  }
  const repeated = /^repeat\(\s*(\d+)\s*,/.exec(value.trim());
  return repeated ? Number(repeated[1]) : tracks;
}

function columnsAt(rules, width) {
  const columns = new Map();
  for (const rule of rules) {
    if (width > rule.max || width < rule.min) continue;
    const value = /(?:^|;)\s*grid-template-columns\s*:\s*([^;]+)/.exec(rule.body)?.[1];
    if (value !== undefined) for (const selector of rule.selectors) columns.set(selector, value.trim());
  }
  return columns;
}

export function phoneProblems(dir) {
  const sheets = sheetsOf(dir);
  if (sheets.length === 0) return ['the page has no styles'];
  const rules = sheets.flatMap(({ text }) => ruleList(text));
  const out = [];
  for (const width of PHONE_WIDTHS) {
    for (const [selector, value] of columnsAt(rules, width)) {
      const tracks = trackCount(value);
      if (tracks > 1) out.push(`at ${width} px ${selector} keeps ${tracks} columns (${value}), so its blocks stand side by side on a phone`);
    }
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [dir, manifest] = process.argv.slice(2);
  const { version } = JSON.parse(readFileSync(manifest, 'utf8'));
  const listed = process.env.LAWCHECK_FILM_DIR ? join(process.env.LAWCHECK_FILM_DIR, 'chapters.json') : fileURLToPath(new URL('../../film/published.json', import.meta.url));
  const { chapters } = JSON.parse(readFileSync(listed, 'utf8'));
  const { facts } = await import('./facts.ts');
  const found = [...problems(dir, version, chapters), ...phoneProblems(dir), ...siteProblems(dir, facts()), ...sharedBarsProblems(dir)];
  if (found.length > 0) {
    console.log(`landing: FAIL  ${found.length} problems in ${dir}`);
    for (const problem of found) console.log(`  ${problem}`);
    process.exit(1);
  }
  const tutorial = chapters.length === 0 ? 'no tutorial section, since no chapter is listed' : `the section #tutorial with its ${chapters.length} chapters`;
  const passed = [
    'its title, description, canonical address, Open Graph, its card and the X card fields',
    'one h1, which leaves the crossed-out word to the styles, and every command as text beside its button',
    `JSON-LD for ${version} with the ids of the site, the page, the tool and ${AUTHOR.name}, and the questions of the page`,
    'the day its words last changed',
    "the icons drawn from brand/icon.svg and the author's link in the footer",
    'llms.txt with the pages of the documentation by task, a 404 page, robots.txt, the sitemap and vercel.json',
    tutorial,
    'every file it loads on its own host',
    `the page a second time at ${PATH}, and every address of the page and of 404.html under it`,
    'the site bar, the tool bar and the footer of chrisdudek.com with their styles, on the page and on 404.html',
    `no grid of more than one column at ${PHONE_WIDTHS.join(', ')} px`,
  ];
  console.log(`landing: PASS  ${dir} has\n${passed.map((one) => `  ${one}`).join('\n')}`);
}
