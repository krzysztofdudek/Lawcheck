// The bars and the footer of chrisdudek.com. The four files in bars/ are copied word for word from the text that site publishes for its tools; VERSION is that text's.
// A change of any of them raises VERSION, and tests/contract/site-bars.test.ts holds that.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const VERSION = '1.1';

const read = (name) => readFileSync(join(import.meta.dirname, 'bars', name), 'utf8');

export const SOURCES = ['site-bar.html', 'tool-bar.html', 'footer.html', 'bars.css'].map(read);
const [SITE_BAR, TOOL_BAR, FOOTER, CSS] = SOURCES;

export const BARS_CSS = CSS.trim();
// The color of the site bar, so that the browser's own bar has it too.
export const THEME_COLOR = /--cd-ground:\s*(#\w+);/.exec(CSS)[1];
export const siteBar = () => SITE_BAR.trim();

// `part` is the place the page is at or under: the tool's name or its docs. `current` is "page" only when the link leads to the page on the screen.
export function toolBar(part, current) {
  const bar = TOOL_BAR.trim().replace(' aria-current="page"', '');
  const label = part === 'docs' ? '>Docs</a>' : '>Lawcheck</a>';
  return bar.replace(label, () => ` aria-current="${current}"${label}`);
}

// The year of the footer is the year of the build.
export const footer = (year = new Date().getFullYear()) => FOOTER.trim().replace('&copy; 2026', `&copy; ${year}`);

const count = (html, pattern) => (html.match(pattern) ?? []).length;
const anyYear = (html) => html.replace(/&copy; \d{4}/g, '&copy; 0');

// `bar` is the tool bar the page holds. The documentation keeps the bar of VitePress, so its pages give none.
export function barsProblems(html, page, bar) {
  const out = [];
  if (!html.includes(siteBar())) out.push(`${page} does not carry the site bar of version ${VERSION}`);
  if (bar !== undefined && !html.includes(bar)) out.push(`${page} does not carry the tool bar of version ${VERSION} with its mark`);
  if (!anyYear(html).includes(anyYear(footer()))) out.push(`${page} does not carry the footer of version ${VERSION}`);
  if (!html.includes(BARS_CSS)) out.push(`${page} does not carry the styles of version ${VERSION}`);
  if (count(html, /<footer[\s>]/g) !== 1) out.push(`${page} has not exactly one footer`);
  if (count(html, /href="#main"/g) !== 1 || count(html, /\sid="main"/g) !== 1) out.push(`${page} has not one skip link and one #main`);
  if (!html.includes(`<meta name="theme-color" content="${THEME_COLOR}">`)) out.push(`${page} does not give the browser the color ${THEME_COLOR}`);
  return out;
}
