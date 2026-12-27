import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressProblems, namedProblems } from '../../site/check-docs-card.mjs';
import { site } from '../../site/landing/build.mjs';
import { oldNameProblems } from '../../site/theme/address.mjs';
import { vercelConfig } from '../../site/docs-vercel.mjs';
import { ROOT } from '../harness/sets.ts';
import { read } from './landing-bench.ts';

const UNDER = '/toolbox/lawcheck/docs';

test('test 2510: the documentation is built under /toolbox/lawcheck/docs, and the check names each address of a page that would leave that path, a link to a page beside it included (control)', () => {
  const page = (address: string): string => `<a class="x" href="${address}">y</a>`;
  for (const address of [`${UNDER}`, `${UNDER}/`, `${UNDER}/install.html#a`, '#top', 'https://lawcheck.dev/', 'mailto:a@b.c']) assert.deepEqual(addressProblems(page(address), 'a.html', UNDER), [], address);
  for (const address of ['./install.html', 'install.html', '/install.html', `${UNDER}-old/`, '//example.org/x']) assert.deepEqual(addressProblems(page(address), 'a.html', UNDER), [`a.html names ${address}, which leaves ${UNDER}`], address);
  assert.deepEqual(addressProblems('<script type="module" src="/assets/app.js"></script>', 'a.html', UNDER), [`a.html names /assets/app.js, which leaves ${UNDER}`]);
  const landing = 'href="https://chrisdudek.com/toolbox/lawcheck"';
  assert.deepEqual(addressProblems(`<a ${landing} target="_self">y</a>`, 'a.html', UNDER), []);
  assert.deepEqual(addressProblems(`<a ${landing}>y</a>`, 'a.html', UNDER), [`a.html has <a ${landing}> without a target, so the script of the page keeps the reader in the documentation`]);
  assert.match(read('site/package.json'), /"build": "vitepress build"/);
  assert.match(read('site/.vitepress/config.ts'), /const BASE = `\$\{DOCS_PATH\}\/`;/);
});

test('test 2511: the host of the documentation redirects no address of a page under /toolbox/lawcheck/docs out of that path, so chrisdudek.com reads each one there, and sends every address outside it there by exactly one first rule (control)', () => {
  const topics = JSON.parse(read('docs/topics.json')) as Array<{ id: string }>;
  assert.deepEqual(Object.keys(vercelConfig(topics)), ['redirects', 'headers'], 'trailingSlash or cleanUrls would send a visit in a circle');
  const { redirects } = vercelConfig(topics);
  const matching = (path: string) => redirects.filter(({ source }) => new RegExp(`^${source.replace(/\.html/g, '\\.html').replace(/:\w+(?=\()/g, '')}$`).test(path));
  for (const path of [UNDER, `${UNDER}/install.html`, `${UNDER}/sitemap.xml`, `${UNDER}/llms.txt`, `${UNDER}/assets/a.js`]) assert.deepEqual(matching(path), [], path);
  for (const redirect of redirects.filter(({ source }) => source.startsWith(UNDER))) assert.ok(redirect.destination.startsWith(UNDER), redirect.source);
  for (const [path, to] of [['/', 'https://chrisdudek.com/toolbox/lawcheck/docs'], ['/index.html', 'https://chrisdudek.com/toolbox/lawcheck/docs'], ['/install', 'https://chrisdudek.com/toolbox/lawcheck/docs/:page.html'], ['/install.html', 'https://chrisdudek.com/toolbox/lawcheck/docs/:page.html'], ['/sitemap.xml', 'https://chrisdudek.com/toolbox/lawcheck/docs/:path'], ['/llms.txt', 'https://chrisdudek.com/toolbox/lawcheck/docs/:path'], ['/toolbox/lawcheck', 'https://chrisdudek.com/toolbox/lawcheck/docs/:path']]) assert.equal(matching(path!)[0]?.destination, to, path);
  for (const path of ['/robots.txt', '/_vercel/insights/script.js']) assert.deepEqual(matching(path), [], path);
});

test('test 2512: nothing a reader reads names lawcheck.dev: README.md, CONTRIBUTING.md, docs/, the entries under Unreleased, the manifests, the text the program and the plugin print from, and the built landing page; the check of the built documentation names a file that does, the changelog excepted (control)', () => {
  const under = (folder: string): string[] => readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).split(sep).join('/'));
  const whole = ['README.md', 'CONTRIBUTING.md', 'package.json', '.claude-plugin/marketplace.json', ...['docs', 'src', 'plugin'].flatMap(under)].filter((file) => file !== 'docs/changelog.md');
  assert.ok(whole.includes('plugin/.plugin/plugin.json') && whole.includes('src/output/docs.ts') && whole.includes('docs/index.md'));
  for (const file of whole) assert.deepEqual(oldNameProblems(read(file), file), []);
  for (const file of ['CHANGELOG.md', 'docs/changelog.md']) assert.deepEqual(oldNameProblems(read(file).split(/^## \[\d/m)[0]!, file), []);
  for (const [file, text] of Object.entries(site().texts)) assert.deepEqual(oldNameProblems(text as string, file), []);

  const named = ['a.html names lawcheck.dev, which no reader is to see'];
  for (const text of ['at https://LawCheck.dev/', '<span>lawcheck</span><span>.dev</span>', '<img alt="docs.lawcheck.dev">']) assert.deepEqual(oldNameProblems(text, 'a.html'), named, text);
  const dir = mkdtempSync(join(tmpdir(), 'lawcheck-old-name-'));
  try {
    for (const name of ['a.html', 'changelog.html', 'vercel.json']) writeFileSync(join(dir, name), 'lawcheck.dev');
    assert.deepEqual(namedProblems(dir), named);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
