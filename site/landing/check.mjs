import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cardProblems, pngProblems, twitterProblems } from '../theme/card.mjs';
import { lostPageProblems } from '../theme/lost.mjs';
import { AUTHOR, authorProblems, iconFileProblems, iconLinkProblems, jsonLdOf, personProblems, SOFTWARE_ID } from '../theme/seo.mjs';
import { closure } from './sources.mjs';

const CANONICAL = 'https://lawcheck.dev/';

const metaOf = (html, attribute, name) => [...html.matchAll(new RegExp(`<meta ${attribute}="${name}" content="([^"]*)"`, 'g'))].map((match) => match[1]);
const count = (html, pattern) => (html.match(pattern) ?? []).length;
const decode = (text) => text.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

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
    for (const file of Object.values(chapter.files)) if (!existsSync(join(dir, 'film', file.name))) out.push(`film/${file.name} of the chapter ${chapter.page} is missing`);
    const card = new RegExp(`<a id="tutorial-${chapter.page}"[^>]*>[\\s\\S]*?</a>`).exec(index)?.[0] ?? '';
    if (!new RegExp(`^<a id="tutorial-${chapter.page}"[^>]*\\bhref="[^"]*/${chapter.page}\\.html"`).test(card)) out.push(`the card of the chapter ${chapter.page} has no link to its page`);
    const still = /<img\b[^>]*>/.exec(card)?.[0] ?? '';
    if (!still.includes(`src="/film/${chapter.files.jpg.name}"`)) out.push(`the card of the chapter ${chapter.page} does not show /film/${chapter.files.jpg.name}`);
    else if (!still.includes('loading="lazy"')) out.push(`the still of the chapter ${chapter.page} loads before it is scrolled to`);
  }
  if (/<(?:video|source|track)\b[^>]*\/film\//.test(index)) out.push('index.html loads a video or a track of a chapter');
  return out;
}

const STORY = /<script type="module" src="\/([^"]+)"><\/script>/;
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

function sheetProblems(dir) {
  const out = [];
  for (const { path, text } of sheetsOf(dir)) {
    for (const [, address] of text.matchAll(/(?:url\(\s*|@import\s+(?=['"]))['"]?([^'")\s]+)/g)) {
      if (isElsewhere(address)) out.push(`${path} loads ${address} from another host`);
      else if (!address.startsWith('data:') && !existsSync(join(dirname(join(dir, path)), address))) out.push(`${path} loads ${address}, and there is no such file`);
    }
  }
  return out;
}

const readable = (html) => decode(html.replace(/<[^>]+>/g, ''));

// The story needs its scripts, and everything it says must also stand in the page itself: the plain part is open, and it holds each change with what Lawcheck printed.
export function plainProblems(index, record) {
  const out = [];
  const main = /<main id="plain"[^>]*>([\s\S]*)<\/main>/.exec(index);
  if (main === null) return ['index.html has no plain part, main#plain'];
  if (/<main id="plain"[^>]*\bhidden\b/.test(index) || /<html[^>]*\bgated\b/.test(index)) out.push('the plain part of index.html is closed before a script runs');
  if (!/<noscript>[\s\S]*?href="#source"[\s\S]*?<\/noscript>/.test(index)) out.push('index.html does not lead a reader without JavaScript to the changes');
  const text = readable(main[1]);
  for (const { id, check } of [...record.edits, record.mended]) if (!text.includes(check.output)) out.push(`the plain part does not show what Lawcheck printed for the change ${id}`);
  return out;
}

// The story starts with one module. All it imports, the record and the files of each change have to lie beside it.
function storyProblems(dir, index) {
  const start = STORY.exec(index)?.[1];
  if (start === undefined) return ['index.html does not start the story'];
  const base = start.slice(0, start.lastIndexOf('stage/'));
  if (readIn(dir, `${base}record.json`) === null) return [`${base}record.json is missing`];
  const record = JSON.parse(readIn(dir, `${base}record.json`));
  const scripts = filesIn(join(dir, base)).filter((path) => /\.m?js$/.test(path));
  const files = Object.fromEntries(scripts.map((path) => [path, readIn(dir, `${base}${path}`)]));
  const parts = Object.keys(files).filter((path) => /^edits\/[^/]+\/page\/parts\/[^/]+$/.test(path));
  const bare = [...record.edits, record.mended].filter(({ id }) => !parts.some((path) => path.startsWith(`edits/${id}/`)));
  const out = bare.map(({ id }) => `the files of the change ${id} are missing`);
  for (const path of [start.slice(base.length), ...parts]) {
    try {
      closure(files, path);
    } catch (error) {
      out.push(error.message);
    }
  }
  return [...out, ...plainProblems(index, record)];
}

const readIn = (dir, name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : null);

function titleProblems(index) {
  const out = [];
  if (count(index, /<h1[\s>]/g) !== 1) out.push(`index.html has ${count(index, /<h1[\s>]/g)} h1 elements, not one`);
  const title = decode(/<title>([^<]*)<\/title>/.exec(index)?.[1] ?? '');
  const named = /^Lawcheck\b/.test(title) && /architecture and rule checks for coding agents/i.test(title);
  if (!named || title.length > 60) out.push(`the title "${title}" does not start with Lawcheck, lacks the category or is over 60 characters`);
  const description = decode(metaOf(index, 'name', 'description')[0] ?? '');
  if (description.length < 70 || description.length > 160) out.push(`the description has ${description.length} characters, outside 70 to 160`);
  return out;
}

function addressProblems(index) {
  const out = [];
  const canonical = [...index.matchAll(/<link rel="canonical" href="([^"]*)"/g)].map((match) => match[1]);
  if (canonical.length !== 1 || canonical[0] !== CANONICAL) out.push(`the canonical address is ${JSON.stringify(canonical)}, not ${CANONICAL} once`);
  for (const property of ['og:title', 'og:description', 'og:type', 'og:site_name', 'og:url']) {
    if (metaOf(index, 'property', property).length !== 1) out.push(`${property} is not there once`);
  }
  if (metaOf(index, 'property', 'og:url')[0] !== CANONICAL) out.push(`og:url is not ${CANONICAL}`);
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
  if (!existsSync(join(dir, 'assets'))) return [];
  return filesIn(join(dir, 'assets')).filter((name) => name.endsWith('.css')).map((name) => ({ path: `assets/${name}`, text: readIn(dir, `assets/${name}`) }));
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
  if (!(readIn(dir, 'robots.txt') ?? '').includes(`Sitemap: ${CANONICAL}sitemap.xml`)) out.push('robots.txt does not name the sitemap');
  if (!(readIn(dir, 'sitemap.xml') ?? '').includes(`<loc>${CANONICAL}</loc>`)) out.push(`sitemap.xml does not hold ${CANONICAL}`);
  try {
    const vercel = JSON.parse(readIn(dir, 'vercel.json') ?? '');
    const docs = vercel.redirects?.some((redirect) => redirect.destination?.startsWith('https://docs.lawcheck.dev/'));
    if (!docs) out.push('vercel.json has no redirect to docs.lawcheck.dev');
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
  out.push(...tutorialProblems(index, dir, chapters), ...storyProblems(dir, index), ...versionProblems(index, version));
  out.push(...lostPageProblems(readIn(dir, '404.html')), ...hostProblems(dir));
  out.push(...loadProblems(dir, 'index.html'), ...loadProblems(dir, '404.html'), ...sheetProblems(dir));
  return out;
}

// The articles of the documentation point at #software, and chrisdudek.com publishes the Person the author's @id names.
export function graphProblems(index) {
  const { nodes, problems: out } = jsonLdOf(index, 'index.html');
  if (out.length > 0) return out;
  const website = nodes.find((node) => node['@type'] === 'WebSite');
  const application = nodes.find((node) => node['@type'] === 'SoftwareApplication');
  if (website?.['@id'] !== `${CANONICAL}#website`) out.push(`the WebSite of the JSON-LD has the @id ${JSON.stringify(website?.['@id'])}, not ${CANONICAL}#website`);
  if (application?.['@id'] !== SOFTWARE_ID) out.push(`the SoftwareApplication of the JSON-LD has the @id ${JSON.stringify(application?.['@id'])}, not ${SOFTWARE_ID}`);
  if (application?.isPartOf?.['@id'] !== `${CANONICAL}#website`) out.push('the SoftwareApplication of the JSON-LD is not part of the WebSite');
  if (typeof application?.image !== 'string' || application.image === '') out.push('the SoftwareApplication of the JSON-LD has no image');
  out.push(...personProblems(application?.author, 'the SoftwareApplication of the JSON-LD'));
  return out;
}

export function llmsProblems(text, facts) {
  if (text === null) return ['llms.txt is missing'];
  const out = [];
  const lines = text.split('\n');
  if (lines[0] !== '# Lawcheck') out.push('llms.txt does not open with the heading # Lawcheck');
  if (!lines.includes(`> ${facts.head.description}`)) out.push('llms.txt does not say what Lawcheck is in the description of the page');
  const hasBlock = (commands) => text.includes(['```', ...commands, '```'].join('\n'));
  if (!hasBlock(facts.install)) out.push(`llms.txt does not give the install command ${facts.install.join('; ')}`);
  for (const [agent, commands] of Object.entries(facts.agents)) {
    if (!lines.includes(`### ${agent}`) || !hasBlock(commands)) out.push(`llms.txt does not name the agent ${agent} with its commands`);
  }
  const { docs, github, npm } = facts.links;
  const links = [['Documentation', docs], ['GitHub', github], ['npm', npm]];
  for (const [name, href] of links) if (!lines.includes(`- [${name}](${href})`)) out.push(`llms.txt does not link ${name} at ${href}`);
  return out;
}

export function siteProblems(dir, facts) {
  const index = readIn(dir, 'index.html');
  if (index === null) return ['index.html is missing'];
  const icons = [...iconLinkProblems(index, 'index.html'), ...iconFileProblems(dir)];
  const page = [...twitterProblems(index, 'index.html'), ...authorProblems(index, 'index.html'), ...graphProblems(index)];
  return [...icons, ...page, ...llmsProblems(readIn(dir, 'llms.txt'), facts)];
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
  if (sheets.length === 0) return ['assets has no stylesheet'];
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
  const found = [...problems(dir, version, chapters), ...phoneProblems(dir), ...siteProblems(dir, facts())];
  if (found.length > 0) {
    console.log(`landing: FAIL  ${found.length} problems in ${dir}`);
    for (const problem of found) console.log(`  ${problem}`);
    process.exit(1);
  }
  console.log(`landing: PASS  ${dir} has one h1, its title, description, canonical address, Open Graph and its card, JSON-LD for ${version} with the ids of the site, the tool and ${AUTHOR.name}, the icons drawn from brand/icon.svg, the X card fields, the author's link in the footer, llms.txt, a 404 page, robots.txt, sitemap.xml and vercel.json, ${chapters.length === 0 ? 'no tutorial section, since no chapter is listed' : `the section #tutorial with its ${chapters.length} chapters`}, every file it loads on its own host, the story with the files of each change, the plain part open without JavaScript and with what Lawcheck printed for each change, and, at ${PHONE_WIDTHS.join(', ')} px, no grid of more than one column`);
}
