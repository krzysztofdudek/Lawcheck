const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function cut(html, pattern, by) {
  if (!pattern.test(html)) throw new Error(`site: the built 404.html has no ${pattern}, so its text cannot be written into it`);
  return html.replace(pattern, () => by);
}

// VitePress builds 404.html with an empty body and fills it in the browser. This one holds its text and loads no app, which would empty it again, so it reads the same without scripts.
export function lostPage(built, { brand, heading, text, links, bar, foot = '' }) {
  const [home, ...others] = links.map(({ href, text: words }) => `<a href="${escape(href)}">${escape(words)}</a>`);
  const body = [
    bar ?? `<header><a href="${escape(links[0].href)}">${escape(brand)}</a></header>`,
    `<main${bar === undefined ? '' : ' id="main" tabindex="-1"'}><h1>${escape(heading)}</h1><p>${escape(text)}</p><p class="links">${[home, ...others].join('')}</p></main>${foot}`,
  ];
  return cut(built, /<div id="app"><\/div>/, `<div class="lost">${body.join('')}</div>`)
    .replace(/\s*<script type="module"[^>]*><\/script>/g, '')
    .replace(/\s*<link rel="modulepreload"[^>]*>/g, '')
    .replace(/\s*<script>window\.__VP_HASH_MAP__[\s\S]*?<\/script>/, '');
}

const count = (html, pattern) => (html.match(pattern) ?? []).length;

export function lostPageProblems(missing, home = '/') {
  if (missing === null) return ['404.html is missing'];
  const out = [];
  if (count(missing, /<h1[\s>]/g) !== 1) out.push('404.html has no single h1');
  if (!missing.includes(`href="${home}"`)) out.push(`404.html has no link to ${home}`);
  if (/<script type="module"/.test(missing)) out.push('404.html loads the app, which would replace its text');
  return out;
}
