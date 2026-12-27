import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DOCS_HOME, DOCS_PATH } from './theme/address.mjs';

// The redirects out of the documentation's host are temporary (307) while the move is tried; true makes them permanent (308).
const PERMANENT = false;

// The host takes a page by the address without .html, with a slash at the end and as /index; each lands once on the address of that page.
// `at` is the path the request starts with, `to` the start of the address it lands on and `home` the first page there.
function redirectsOf({ at, to, home, permanent }, list) {
  return [
    ...['index', 'index/', 'index.html', 'index.html/'].map((form) => ({ source: `${at}/${form}`, destination: home, permanent })),
    { source: `${at}/:page(${list})`, destination: `${to}/:page.html`, permanent },
    { source: `${at}/:page(${list})/`, destination: `${to}/:page.html`, permanent },
    { source: `${at}/:page(${list}).html/`, destination: `${to}/:page.html`, permanent },
  ];
}

export function vercelConfig(topics) {
  const list = topics.map((topic) => topic.id).filter((id) => id !== 'index').join('|');
  const away = { at: '', to: DOCS_HOME, home: DOCS_HOME, permanent: PERMANENT };
  // What stays on this host: the documentation, the robots.txt of its root and what Vercel serves itself.
  const kept = `${DOCS_PATH.slice(1)}(?:/|$)|robots\\.txt$|_vercel/`;
  return {
    redirects: [
      ...redirectsOf({ at: DOCS_PATH, to: DOCS_PATH, home: DOCS_PATH, permanent: true }, list),
      { source: '/', destination: DOCS_HOME, permanent: PERMANENT },
      ...redirectsOf(away, list),
      { source: `/:page(${list}).html`, destination: `${DOCS_HOME}/:page.html`, permanent: PERMANENT },
      { source: `/:path((?!${kept}).*)`, destination: `${DOCS_HOME}/:path`, permanent: PERMANENT },
    ],
    headers: [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      { source: `${DOCS_PATH}/assets/(.*)`, headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
    ],
  };
}

export function problems(dir, topics) {
  const out = [];
  for (const topic of topics) {
    const file = topic.id === 'index' ? 'index.html' : `${topic.id}.html`;
    if (!existsSync(join(dir, file))) out.push(`${file} is missing, and docs/topics.json lists the page ${topic.id}`);
  }
  if (!existsSync(join(dir, '404.html'))) out.push('404.html is missing');
  return out;
}

function main(dir, topicsFile) {
  const topics = JSON.parse(readFileSync(topicsFile, 'utf8'));
  const under = DOCS_PATH.slice(1);
  const found = problems(join(dir, under), topics).map((problem) => `${under}/${problem}`);
  if (!existsSync(join(dir, '404.html'))) found.push('404.html is missing');
  if (found.length > 0) {
    process.stderr.write(`docs on Vercel: the built site is not whole\n${found.join('\n')}\n`);
    process.exit(1);
  }
  writeFileSync(join(dir, 'vercel.json'), `${JSON.stringify(vercelConfig(topics), null, 2)}\n`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [dir, topicsFile] = process.argv.slice(2);
  if (!dir || !topicsFile) {
    process.stderr.write('usage: node site/docs-vercel.mjs <built site> <docs/topics.json>\n');
    process.exit(2);
  }
  main(resolve(dir), resolve(topicsFile));
}
