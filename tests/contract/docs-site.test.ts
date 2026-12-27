import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../harness/sets.ts';
import { heads, headProblems, HOME_NAME, llms, SITE_NAME, structured } from '../../site/.vitepress/head.ts';
import type { Head } from '../../site/.vitepress/head.ts';
import { labelOf } from '../../site/.vitepress/labels.ts';
import { site } from '../../site/landing/build.mjs';
import { articleProblems } from '../../site/check-docs-card.mjs';
import { dataProblems, shownTrail } from '../../site/theme/article.mjs';
import { depth, printed } from '../../site/theme/printed.mjs';
import { jsonLdOf, jsonLdText } from '../../site/theme/seo.mjs';
import { countVisits, visitProblems, VISITS } from '../../site/theme/visits.mjs';

const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const textOf = (id: string): string => read(`docs/${id}.md`);
const manifest = JSON.parse(read('package.json')) as { name: string; license: string; engines: { node: string }; repository: { url: string } };
const topics = JSON.parse(read('docs/topics.json')) as Array<{ id: string; title: string; section: string }>;

const install = heads.find((head) => head.id === 'install')!;
const dates = { published: '2026-11-20', changed: '2026-12-01' };
const steps = [{ name: 'Lawcheck', href: 'https://chrisdudek.com/toolbox/lawcheck' }, { name: 'Documentation', href: '/toolbox/lawcheck/docs/' }, { name: 'Install' }];

function pageOf({ head = install, graph = structured(head, dates, steps.map((step) => step.name)), shown = steps, day = dates.changed, name = SITE_NAME }: { head?: Head; graph?: object; shown?: Array<{ name: string; href?: string }>; day?: string; name?: string } = {}): string {
  const trail = shown.map((step) => `<li>${step.href ? `<a href="${step.href}">${step.name}</a>` : `<span aria-current="page">${step.name}</span>`}</li>`).join('');
  return `<html lang="en"><head><meta name="description" content="${head.description}"><link rel="canonical" href="${head.url}"><meta property="og:site_name" content="${name}"><meta property="og:title" content="${head.title}">
<script type="application/ld+json">${jsonLdText(graph)}</script></head><body><nav aria-label="Breadcrumb"><ol>${trail}</ol></nav><p>This page changed on <time datetime="${day}">${day}</time></p></body></html>`;
}

test('test 2501: every page of docs/topics.json has a title of at most 60 characters, a description of whole sentences between 110 and 155 characters, both its own, no number that its page does not say, and at most three related pages, and each fault planted is named (control)', () => {
  assert.deepEqual(heads.map((head) => head.id), topics.map((topic) => topic.id));
  assert.deepEqual(headProblems(heads, textOf), []);
  const [index, second] = heads;
  const others = heads.filter((head) => head !== second);
  const faults = (changed: Partial<Head>): string[] => headProblems([index!, { ...second!, ...changed }, ...others.slice(1)], textOf);
  const id = second!.id;
  assert.deepEqual(faults({ title: `${'Long title '.repeat(6)}` }), [`${id}: the title has 66 characters, over 60`]);
  assert.deepEqual(faults({ description: 'Too short.' }), [`${id}: the description has 10 characters, outside 110 to 155`]);
  const cut = `${second!.description.slice(0, 118)}…`;
  assert.deepEqual(faults({ description: cut }), [`${id}: the description is not made of whole sentences without a double quote`]);
  assert.deepEqual(faults({ title: 'Install it in 97 steps' }), [`${id}: the title or the description says 97, and the page does not`]);
  assert.deepEqual(faults({ related: ['codes', 'config', 'json', 'files'] }), [`${id}: 4 related pages, over 3`]);
  assert.deepEqual(faults({ related: [id, 'gone'] }), [`${id}: the related page ${id} is not another page of docs/topics.json`, `${id}: the related page gone is not another page of docs/topics.json`]);
  assert.deepEqual(faults({ title: index!.title }), [`two pages have the title ${JSON.stringify(index!.title)}`]);
  assert.deepEqual(headProblems(others, textOf).slice(-1), [`pages.json names ${id}, which is not a page of docs/topics.json`]);
});

test('test 2502: the data of a page of the documentation names the site Lawcheck, dates the article as git does, and gives the steps and the day the page shows; the landing page names the same site, and each fault planted is named (control)', () => {
  assert.deepEqual(dataProblems(pageOf(), 'install.html', dates), []);
  assert.deepEqual(articleProblems(pageOf(), 'install.html'), []);
  assert.deepEqual(shownTrail(pageOf()).map((step) => step.name), ['Lawcheck', 'Documentation', 'Install']);
  assert.deepEqual(dataProblems(pageOf({ graph: structured(install, {}, steps.map((step) => step.name)) }), 'install.html', {}), ['install.html: the page says it changed on "2026-12-01", and git says missing']);
  assert.deepEqual(dataProblems(pageOf({ day: '2026-12-02' }), 'install.html', dates), ['install.html: the page says it changed on "2026-12-02", and git says "2026-12-01"']);
  assert.deepEqual(dataProblems(pageOf(), 'install.html', { ...dates, published: '2026-11-21' }), ['install.html: the TechArticle\'s datePublished is "2026-11-20", not "2026-11-21"']);
  assert.deepEqual(dataProblems(pageOf({ name: HOME_NAME }), 'install.html', dates), ['install.html: og:site_name is not Lawcheck']);
  const short = [steps[1]!, steps[2]!];
  assert.deepEqual(dataProblems(pageOf({ shown: short }), 'install.html', dates).map((problem) => problem.split(' says ')[0]), ['install.html: the BreadcrumbList', 'install.html: the first step above the title does not lead to https://chrisdudek.com/toolbox/lawcheck']);

  const nodeOf = (html: string, type: string): Record<string, unknown> => jsonLdOf(html, 'p').nodes.find((node: { '@type': string }) => node['@type'] === type)!;
  const website = nodeOf(pageOf(), 'WebSite');
  const named = nodeOf(site().texts['index.html']!, 'SoftwareApplication').softwareHelp as Record<string, unknown>;
  assert.deepEqual(named, Object.fromEntries(Object.keys(named).map((key) => [key, website[key]])), 'the landing page describes the site of the documentation in its own words');
  assert.deepEqual([named['@id'], named.name, named.alternateName], ['https://chrisdudek.com/toolbox/lawcheck/docs/#website', 'Lawcheck', 'Lawcheck documentation']);
});

test('test 2503: llms.txt of the documentation says what package.json says of the license, the install and Node, and lists every page once under its section, with the title and the description its head gives', () => {
  const text = llms();
  assert.ok(text.startsWith(`# Lawcheck documentation\n\n> ${heads[0]!.description}\n`), text);
  assert.deepEqual([...text.matchAll(/^## (.*)$/gm)].map((match) => match[1]), [...new Set(topics.map((topic) => topic.section))]);
  const [facts, ...sections] = text.split('\n## ');
  assert.ok(facts!.includes(`\n- License: ${manifest.license}, `) && facts!.includes(`\`npm install --global ${manifest.name}\`, with Node ${/\d+/.exec(manifest.engines.node)![0]} or later`), facts);
  for (const address of ['https://chrisdudek.com/toolbox/lawcheck', manifest.repository.url.replace(/^git\+|\.git$/g, ''), `https://www.npmjs.com/package/${manifest.name}`]) assert.ok(facts!.includes(`: ${address}\n`), address);
  assert.deepEqual([...sections.join('\n').matchAll(/^- .*$/gm)].map((match) => match[0]).sort(), heads.map((head) => `- [${head.name}](${head.url}): ${head.description}`).sort());
});

test('test 2504: the bar of a block of code on the documentation names the file the text before it names, the terminal for a command and for what Lawcheck prints, and the law, the settings or the language otherwise', () => {
  const label = (language: string, content: string, before = ''): string => labelOf({ language, content, before });
  assert.equal(label('sh', 'npm install --global lawcheck\n'), 'Shell');
  assert.equal(label('text', '$ lawcheck check\n'), 'Terminal');
  assert.equal(label('output', 'PASS  2 files\n'), 'Terminal');
  assert.equal(label('text', 'src/a.ts:3  error[may-use]  ui may not use db\n'), 'Terminal');
  assert.equal(label('text', '/lawcheck:setup\n'), 'Session');
  assert.equal(label('yaml', 'types:\n  ui: {}\n'), '.lawcheck/law.yaml');
  assert.equal(label('yaml', 'reviewer:\n  provider: codex\n'), '.lawcheck/config.yaml');
  assert.equal(label('js', 'export default {};\n', 'Write the rule in `.lawcheck/rules/no-todo.mjs`:'), '.lawcheck/rules/no-todo.mjs');
  assert.equal(label('js', 'export default {};\n', 'It reads `a.ts`. The rule is `b.mjs`, beside `c.mjs`:'), 'b.mjs');
  assert.equal(label('json', '{}\n', 'The answer:'), 'JSON');
});

test('test 2505: an error is marked red and a warning yellow in what Lawcheck prints on both sites, and a line that goes on keeps its depth', () => {
  assert.equal(printed('a.ts:3  error[may-use]  FAIL'), 'a.ts:3  <b>error[may-use]</b>  <b>FAIL</b>');
  assert.equal(printed('a.ts:3  warning[size]'), 'a.ts:3  <b class="warns">warning[size]</b>');
  assert.equal(printed('PASS  2 files'), '<b class="pass">PASS</b>  2 files');
  assert.deepEqual(['a', '  a', '   a', '    a', `${' '.repeat(20)}a`].map(depth), [0, 2, 2, 4, 8]);
});

test('test 2506: every page of the two sites counts its visit on lawcheck.dev, docs.lawcheck.dev and the previews of vercel.app and asks for nothing on another host, and each fault planted is named (control)', () => {
  const { texts } = site();
  for (const name of ['index.html', '404.html']) assert.deepEqual(visitProblems(texts[name]!, name), []);
  // The documentation is built by VitePress, which this test does not run: its config puts the script into the head of every page, and its check asks each built page.
  assert.match(read('site/.vitepress/config.ts'), /\['script', \{\}, countVisits\],/);
  const check = read('site/check-docs-card.mjs');
  assert.ok(check.includes('...visitProblems(html, file)') && check.includes("...visitProblems(readIn(dir, '404.html') ?? '', '404.html')"));
  const page = `<head><script>${countVisits}</script></head>`;
  assert.deepEqual(visitProblems(page, 'a.html'), []);
  assert.deepEqual(visitProblems('<head></head>', 'a.html'), ['a.html has 0 scripts that count a visit, not one']);
  assert.deepEqual(visitProblems(page + page, 'a.html'), ['a.html has 2 scripts that count a visit, not one']);
  assert.deepEqual(visitProblems(`<script defer src="${VISITS}"></script>`, 'a.html'), [`a.html asks for ${VISITS} on every host`]);
  assert.deepEqual(visitProblems(page.replace('(docs\\.)?', ''), 'a.html'), ['a.html counts no visit on docs.lawcheck.dev']);
  assert.deepEqual(visitProblems(page.replace('{ src:', "{ src: 'https://example.org' +"), 'a.html').length, 4);
  assert.ok(visitProblems(page.replace(/if \(.*?\) \{/, 'if (true) {'), 'a.html').includes(`a.html asks for ${VISITS} on localhost`));
});
