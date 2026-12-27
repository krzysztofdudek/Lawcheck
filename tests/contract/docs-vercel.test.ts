import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { git, GIT_ENV, inTemp, write } from '../acceptance/helpers.ts';
import { ROOT } from '../harness/sets.ts';
import { problems, vercelConfig } from '../../site/docs-vercel.mjs';
import { addedOn, changedOn, sitemapProblems } from '../../site/theme/dates.mjs';
import { lostPage, lostPageProblems } from '../../site/theme/lost.mjs';
import { jsonLdOf, jsonLdText } from '../../site/theme/seo.mjs';

const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const topics = JSON.parse(read('docs/topics.json')) as Array<{ id: string }>;

type Step = { name?: string; uses?: string; run?: string; if?: string; env?: Record<string, string> };
type Workflow = { on: { workflow_run?: unknown; workflow_dispatch?: { inputs?: { production?: unknown } } }; jobs: Record<string, { needs?: string; environment?: string; steps: Step[] }> };

test('test 1051: the redirects of the documentation host send every page of docs/topics.json without .html, and each of its forms with a slash at the end, and every form of /index, to the one address the page names, and no other form (control)', () => {
  const config = vercelConfig([{ id: 'index' }, { id: 'install' }, { id: 'quick-start' }]);
  assert.deepEqual(config.redirects, [
    { source: '/index', destination: '/', permanent: true },
    { source: '/index/', destination: '/', permanent: true },
    { source: '/index.html', destination: '/', permanent: true },
    { source: '/index.html/', destination: '/', permanent: true },
    { source: '/:page(install|quick-start)', destination: '/:page.html', permanent: true },
    { source: '/:page(install|quick-start)/', destination: '/:page.html', permanent: true },
    { source: '/:page(install|quick-start).html/', destination: '/:page.html', permanent: true },
    { source: '/toolbox/lawcheck/docs/index', destination: '/toolbox/lawcheck/docs', permanent: true },
    { source: '/toolbox/lawcheck/docs/index/', destination: '/toolbox/lawcheck/docs', permanent: true },
    { source: '/toolbox/lawcheck/docs/index.html', destination: '/toolbox/lawcheck/docs', permanent: true },
    { source: '/toolbox/lawcheck/docs/index.html/', destination: '/toolbox/lawcheck/docs', permanent: true },
    { source: '/toolbox/lawcheck/docs/:page(install|quick-start)', destination: '/toolbox/lawcheck/docs/:page.html', permanent: true },
    { source: '/toolbox/lawcheck/docs/:page(install|quick-start)/', destination: '/toolbox/lawcheck/docs/:page.html', permanent: true },
    { source: '/toolbox/lawcheck/docs/:page(install|quick-start).html/', destination: '/toolbox/lawcheck/docs/:page.html', permanent: true },
  ]);
  const real = vercelConfig(topics);
  const lists = real.redirects.flatMap((redirect) => /\/:page\((.*)\)/.exec(redirect.source)?.[1] ?? []);
  assert.equal(lists.length, 6);
  assert.equal(new Set(lists).size, 1);
  const listed = lists[0]!.split('|');
  assert.deepEqual(listed, topics.map((topic) => topic.id).filter((id) => id !== 'index'));
  assert.equal(listed.length, topics.length - 1);
  assert.ok(real.redirects.every((redirect) => redirect.permanent === true));
  assert.ok(listed.every((id) => /^[a-z0-9-]+$/.test(id)), 'a page id with a dot or a slash would match a file of the build');
  assert.ok(!listed.includes('index'));
});

test('test 1052: the check of the built documentation names each page of docs/topics.json that is missing and a missing 404 page, and passes a whole site (control)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lawcheck-docs-vercel-'));
  try {
    const pages = [{ id: 'index' }, { id: 'install' }];
    for (const name of ['index.html', 'install.html', '404.html']) writeFileSync(join(dir, name), 'x');
    assert.deepEqual(problems(dir, pages), []);
    rmSync(join(dir, 'install.html'));
    assert.deepEqual(problems(dir, pages), ['install.html is missing, and docs/topics.json lists the page install']);
    rmSync(join(dir, 'index.html'));
    rmSync(join(dir, '404.html'));
    assert.deepEqual(problems(dir, pages), ['index.html is missing, and docs/topics.json lists the page index', 'install.html is missing, and docs/topics.json lists the page install', '404.html is missing']);
    mkdirSync(join(dir, 'assets'));
    assert.deepEqual(problems(dir, []), ['404.html is missing']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('test 1053: the workflow that deploys the documentation to Vercel holds the token in one job that runs no code of the repository, pins the CLI as the landing page does, deploys its own project, and deploys to production only after a release or on the production input (control)', () => {
  const docs = parse(read('.github/workflows/docs-vercel.yml')) as Workflow;
  const landing = parse(read('.github/workflows/landing.yml')) as Workflow;
  assert.ok(docs.on.workflow_run && docs.on.workflow_dispatch?.inputs?.production);
  const build = docs.jobs.build!;
  const deploy = docs.jobs.deploy!;
  assert.equal(deploy.needs, 'build');
  assert.equal(deploy.environment, 'vercel');
  assert.ok(build.steps.every((step) => !JSON.stringify(step).includes('VERCEL_TOKEN')), 'the build job holds no token');
  assert.deepEqual(deploy.steps.map((step) => step.uses ?? step.run), ['actions/download-artifact@v8', 'actions/setup-node@v7', 'npx --yes vercel@66.6.0 deploy docs --prod --yes', 'npx --yes vercel@66.6.0 deploy docs --yes']);
  const cli = (workflow: Workflow): string[] => workflow.jobs.deploy!.steps.map((step) => /vercel@[\d.]+/.exec(step.run ?? '')?.[0]).filter((version): version is string => version !== undefined);
  assert.deepEqual([...new Set(cli(docs))], [...new Set(cli(landing))]);
  const projects = deploy.steps.map((step) => step.env?.VERCEL_PROJECT_ID).filter((id) => id !== undefined);
  assert.deepEqual(projects, ['${{ vars.VERCEL_DOCS_PROJECT_ID }}', '${{ vars.VERCEL_DOCS_PROJECT_ID }}']);
  assert.notEqual(projects[0], landing.jobs.deploy!.steps.find((step) => step.env?.VERCEL_PROJECT_ID)?.env?.VERCEL_PROJECT_ID);
  assert.equal(deploy.steps[2]!.if, "github.event_name == 'workflow_run' || inputs.production");
  assert.equal(deploy.steps[3]!.if, "github.event_name == 'workflow_dispatch' && !inputs.production");
});

test('test 1516: the documentation host serves the hashed files of /assets for a year as immutable, and no other path with a cache header of its own (control)', () => {
  const config = vercelConfig(topics) as { headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }> };
  assert.deepEqual(config.headers.filter((rule) => rule.source === '/assets/(.*)'), [{ source: '/assets/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] }]);
  assert.ok(config.headers.filter((rule) => !['/assets/(.*)', '/toolbox/lawcheck/docs/assets/(.*)'].includes(rule.source)).every((rule) => rule.headers.every((header) => header.key !== 'Cache-Control')));
  assert.deepEqual(config.headers.find((rule) => rule.source === '/toolbox/lawcheck/docs/assets/(.*)')?.headers, config.headers.find((rule) => rule.source === '/assets/(.*)')?.headers);
  const landing = JSON.parse(read('site/landing/public/vercel.json')) as typeof config;
  assert.deepEqual(config.headers.find((rule) => rule.source === '/assets/(.*)'), { source: '/assets/(.*)', headers: landing.headers.find((rule) => rule.source === '/toolbox/lawcheck/assets/(.*)')!.headers }, 'the two hosts cache the assets alike');
});

test('test 2300: 404.html of the documentation holds its heading, its text and its links before any script runs, and the check names the empty page that VitePress builds (control)', () => {
  const built = '<head><link rel="modulepreload" href="/assets/theme.js">\n<script type="module" src="/assets/app.js"></script></head><body><div id="app"></div>\n<script>window.__VP_HASH_MAP__=JSON.parse("{}");</script></body>';
  const texts = { brand: 'lawcheck 1.2.3', heading: 'No page', text: 'It <moved>.', links: [{ href: '/', text: 'Home' }, { href: 'https://example.com/', text: 'Example' }] };
  const page = lostPage(built, texts);
  assert.equal(page, '<head></head><body><div class="lost"><header><a href="/">lawcheck 1.2.3</a></header><main><h1>No page</h1><p>It &lt;moved&gt;.</p><p class="links"><a href="/">Home</a><a href="https://example.com/">Example</a></p></main></div></body>');
  assert.deepEqual(lostPageProblems(page), []);
  assert.ok(lostPage(built, { ...texts, foot: '<footer>Report a problem</footer>' }).includes('</main><footer>Report a problem</footer></div></body>'));
  assert.deepEqual(lostPageProblems(built), ['404.html has no single h1', '404.html has no link to /', '404.html loads the app, which would replace its text']);
  assert.deepEqual(lostPageProblems(null), ['404.html is missing']);
  assert.throws(() => lostPage('<body></body>', texts), /the built 404\.html has no/);
});

test('test 2301: the sitemap of the documentation gives each page the day its file last changed in git, and no date where the clone does not hold the history (control)', async () => {
  await inTemp(async (dir) => {
    const repo = join(dir, 'repo');
    const commitOn = (day: string, files: string[]): void => {
      for (const file of files) write(repo, file, `${day}\n`);
      git(repo, 'add', '-A');
      execFileSync('git', ['commit', '-q', '-m', day], { cwd: repo, env: { ...GIT_ENV, GIT_COMMITTER_DATE: `${day}T12:00:00Z` } });
    };
    mkdirSync(repo);
    git(repo, 'init', '-q', '-b', 'main');
    commitOn('2026-01-02', ['docs/index.md', 'docs/install.md']);
    commitOn('2026-03-04', ['docs/install.md', 'README.md']);
    assert.deepEqual([...changedOn(repo, 'docs')].sort(), [['docs/index.md', '2026-01-02'], ['docs/install.md', '2026-03-04']]);
    assert.deepEqual([...addedOn(repo, 'docs')].sort(), [['docs/index.md', '2026-01-02'], ['docs/install.md', '2026-01-02']]);
    git(dir, 'clone', '-q', '--depth', '1', pathToFileURL(repo).href, 'shallow');
    assert.deepEqual([...changedOn(join(dir, 'shallow'), 'docs')], []);
    assert.deepEqual([...changedOn(dir, 'docs')], []);
    for (const root of [join(dir, 'shallow'), dir]) assert.deepEqual([...addedOn(root, 'docs')], []);
  });
  const pages = [{ url: 'https://x/', source: 'docs/index.md' }, { url: 'https://x/install.html', source: 'docs/install.md' }];
  const dates = new Map([['docs/index.md', '2026-01-02'], ['docs/install.md', '2026-03-04']]);
  const map = (first: string, second: string): string => `<urlset><url><loc>https://x/</loc>${first}</url><url><loc>https://x/install.html</loc>${second}</url></urlset>`;
  const whole = map('<lastmod>2026-01-02</lastmod>', '<lastmod>2026-03-04</lastmod>');
  assert.deepEqual(sitemapProblems(whole, pages, dates), []);
  assert.deepEqual(sitemapProblems(map('', ''), pages, new Map()), []);
  assert.deepEqual(sitemapProblems(map('', '<lastmod>2026-01-02</lastmod>'), pages, dates), ['sitemap.xml dates https://x/ not at all, and docs/index.md changed on 2026-01-02', 'sitemap.xml dates https://x/install.html 2026-01-02, and docs/install.md changed on 2026-03-04']);
  assert.deepEqual(sitemapProblems(whole, pages, new Map()), ['sitemap.xml dates https://x/ 2026-01-02, and docs/index.md has no date in git', 'sitemap.xml dates https://x/install.html 2026-03-04, and docs/install.md has no date in git']);
  assert.deepEqual(sitemapProblems('<urlset></urlset>', pages.slice(0, 1), dates), ['sitemap.xml does not hold https://x/']);
  assert.deepEqual(sitemapProblems(null, pages, dates), ['sitemap.xml is missing']);
});

test('test 2302: the text of the two sites is painted once: its fonts come with the first paint or not at all, and the one font that may come later, the headline font, takes the place of a system font set to its width', () => {
  const facesOf = (file: string): string[] => [...read(file).matchAll(/@font-face \{([^}]*)\}/g)].map((match) => match[1]!);
  const faces = facesOf('site/theme/fonts.css');
  assert.equal(faces.length, 2);
  for (const face of faces) assert.match(face, /\bfont-display: optional;/);
  const [headline, standIn, ...others] = facesOf('site/theme/headline.css');
  assert.deepEqual(others, []);
  assert.match(headline!, /font-family: 'Archivo';[^]*font-display: swap;/);
  assert.match(standIn!, /font-family: 'Archivo stand-in';[^]*src: local\([^]*size-adjust: \d+%;/);
  for (const sheet of ['site/landing/style.css', 'site/.vitepress/theme/frame.css', 'site/.vitepress/theme/text.css']) assert.deepEqual(facesOf(sheet), [], `${sheet} brings a font of its own`);
  for (const sheet of ['site/landing/style.css', 'site/.vitepress/theme/frame.css']) assert.match(read(sheet), /--head: 'Archivo', 'Archivo stand-in',/, sheet);
});

test('test 2260: a description that holds </script> stays whole inside the structured data of a page, and cuts the block short when it is written as it is (control)', () => {
  const graph = { '@graph': [{ '@type': 'TechArticle', description: 'A page about </script> and <b>.' }] };
  const page = (text: string): string => `<head><script type="application/ld+json">${text}</script></head>`;
  assert.deepEqual(jsonLdOf(page(jsonLdText(graph)), 'a.html'), { nodes: graph['@graph'], problems: [] });
  assert.match(jsonLdOf(page(JSON.stringify(graph)), 'a.html').problems[0]!, /^a\.html: the JSON-LD does not parse/);
  for (const config of ['site/.vitepress/config.ts', 'site/landing/head.mjs']) assert.match(read(config), /jsonLdText\(/, `${config} writes its structured data through jsonLdText`);
});
