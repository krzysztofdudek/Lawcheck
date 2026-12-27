import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { inTemp } from '../acceptance/helpers.ts';
import { build, site } from '../../site/landing/build.mjs';
import { pathProblems } from '../../site/landing/check.mjs';
import { read } from './landing-bench.ts';

const PATH = '/toolbox/lawcheck';
const ICONS = ['favicon.ico', 'icon.svg', 'icon-192.png', 'apple-touch-icon.png'];

test('test 2507: the built landing page holds the page a second time at /toolbox/lawcheck, byte for byte, with its fonts, icons and card under that path and the old addresses of the card, the pictures and the icons still there, names every address of the page and of 404.html under the path, and each fault planted is named (control)', async () => {
  const { fonts } = site();
  await inTemp(async (dir) => {
    const [modules, out] = [join(dir, 'modules'), join(dir, 'dist')];
    for (const { path } of fonts) {
      mkdirSync(dirname(join(modules, path)), { recursive: true });
      writeFileSync(join(modules, path), 'a font');
    }
    await build(out, modules);
    const at = (file: string): Buffer => readFileSync(join(out, file));
    const index = at('index.html').toString();
    assert.deepEqual(at('toolbox/lawcheck/index.html'), at('index.html'));
    for (const file of ['llms.txt', 'og.png', 'story.png', 'story-tall.png', ...ICONS]) assert.deepEqual(at(`toolbox/lawcheck/${file}`), at(file), file);
    for (const file of ['story.png', 'story-tall.png', 'llms.txt', 'robots.txt', 'toolbox/lawcheck/sitemap.xml', '404.html', 'vercel.json']) assert.ok(at(file).length > 0, file);
    assert.ok(fonts.every(({ to }) => to.startsWith('toolbox/lawcheck/assets/') && at(to).length > 0));
    assert.deepEqual(pathProblems(out, index), []);

    const outside = index.replace(`class="name" href="${PATH}"`, 'class="name" href="/"').replace('</style>', "a{background:url('/assets/x.png')}</style>");
    writeFileSync(join(out, 'index.html'), outside);
    assert.deepEqual(pathProblems(out, outside), ['toolbox/lawcheck/index.html is not index.html', `index.html names /assets/x.png, outside ${PATH}`, `index.html names /, outside ${PATH}`]);
    writeFileSync(join(out, '404.html'), `<img src="${PATH}-old/x.png"><a href="https://docs.lawcheck.dev/">d</a>`);
    rmSync(join(out, 'toolbox'), { recursive: true });
    assert.deepEqual(pathProblems(out, index).slice(0, 2), ['toolbox/lawcheck/index.html is missing', 'toolbox/lawcheck/llms.txt is missing']);
    assert.ok(pathProblems(out, index).includes(`404.html names ${PATH}-old/x.png, outside ${PATH}`));
  });
});

type Rule = { source: string };
// The forms of a source that vercel.json takes: a name with its own pattern, `:path*`, `:path+` and a bare name.
const patternOf = (source: string): string => source.replace(/\/:\w+\*/g, '(?:/.*)?').replace(/:\w+\+/g, '.+').replace(/:\w+(?=\()/g, '').replace(/:\w+/g, '[^/]+');
const matches = ({ source }: Rule, path: string): boolean => new RegExp(`^${patternOf(source)}$`).test(path);

test('test 2508: the host of the landing page redirects and rewrites no address at /toolbox/lawcheck or below it, from which chrisdudek.com reads the page, so no visit goes in a circle (control)', () => {
  const config = JSON.parse(read('site/landing/public/vercel.json')) as { redirects: Rule[]; rewrites?: Rule[]; trailingSlash?: boolean; cleanUrls?: boolean };
  assert.deepEqual([config.trailingSlash, config.cleanUrls], [undefined, undefined], 'each of the two makes the host redirect addresses that no rule names');
  const moved = (path: string): Rule[] => [...config.redirects, ...(config.rewrites ?? [])].filter((rule) => matches(rule, path));
  const under = [PATH, `${PATH}/`, ...['index.html', 'og.png', ...ICONS, 'assets/x/fonts/a.woff2', 'film/ci.jpg', 'install', 'docs'].map((file) => `${PATH}/${file}`)];
  for (const path of under) assert.deepEqual(moved(path), [], path);
  assert.equal(moved('/install').length, 1);
  for (const source of [PATH, `${PATH}/:path*`, '/toolbox/:path+', '/toolbox/:tool', '/:path*', '/(.*)']) assert.ok(matches({ source }, PATH), source);
});

test('test 2509: lawcheck.dev sends a reader of / to https://chrisdudek.com/toolbox/lawcheck with a temporary redirect, sends /sitemap.xml to the sitemap under that path and each old path of the documentation to its page there, and answers every other address it had as before (control)', () => {
  const config = JSON.parse(read('site/landing/public/vercel.json')) as { redirects: Array<Rule & { destination: string; permanent: boolean }> };
  assert.deepEqual(config.redirects.filter((rule) => matches(rule, '/')), [{ source: '/', destination: 'https://chrisdudek.com/toolbox/lawcheck', permanent: false }]);
  const served = ['story.png', 'story-tall.png', 'og.png', 'icon.svg', 'icon-192.png', 'apple-touch-icon.png', 'favicon.ico', 'film/x.mp4', 'llms.txt', 'robots.txt', '404.html', 'no-such-page'];
  for (const file of served) assert.deepEqual(config.redirects.filter((rule) => matches(rule, `/${file}`)), [], file);
  for (const old of ['/install', '/install.html', '/docs', '/docs/install', '/index', '/index.html']) {
    const [rule, ...others] = config.redirects.filter((one) => matches(one, old));
    assert.ok(rule !== undefined && others.length === 0 && rule.permanent && rule.destination.startsWith('https://chrisdudek.com/toolbox/lawcheck/docs'), old);
  }
  assert.deepEqual(config.redirects.filter((rule) => matches(rule, '/sitemap.xml')), [{ source: '/sitemap.xml', destination: 'https://chrisdudek.com/toolbox/lawcheck/sitemap.xml', permanent: false }]);
  assert.equal(site().texts['sitemap.xml'], undefined);
  assert.ok(!site().texts['robots.txt']!.includes('Sitemap:'));
});
