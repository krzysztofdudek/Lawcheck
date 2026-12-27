import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DOCS_PATH } from './theme/address.mjs';

// The documentation's host takes a page by the form without .html, by the forms with a slash at the end and by /index; each lands once on the address of that page.
// `at` is the path the pages lie under, empty for the root of the host.
function redirectsAt(at, list) {
  const root = at === '' ? '/' : at;
  return [
    { source: `${at}/index`, destination: root, permanent: true },
    { source: `${at}/index/`, destination: root, permanent: true },
    { source: `${at}/index.html`, destination: root, permanent: true },
    { source: `${at}/index.html/`, destination: root, permanent: true },
    { source: `${at}/:page(${list})`, destination: `${at}/:page.html`, permanent: true },
    { source: `${at}/:page(${list})/`, destination: `${at}/:page.html`, permanent: true },
    { source: `${at}/:page(${list}).html/`, destination: `${at}/:page.html`, permanent: true },
  ];
}

export function vercelConfig(topics) {
  const pages = topics.map((topic) => topic.id).filter((id) => id !== 'index');
  const list = pages.join('|');
  return {
    redirects: [...redirectsAt('', list), ...redirectsAt(DOCS_PATH, list)],
    headers: [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      ...['', DOCS_PATH].map((at) => ({ source: `${at}/assets/(.*)`, headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] })),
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
  const found = [...problems(dir, topics), ...problems(join(dir, under), topics).map((problem) => `${under}/${problem}`)];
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
