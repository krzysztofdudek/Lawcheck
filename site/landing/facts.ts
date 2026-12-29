import pilot from '../../film/pilot.json' with { type: 'json' };
import topics from '../../docs/topics.json' with { type: 'json' };
import { PATH } from '../theme/address.mjs';
import { GITHUB, LINK, manifest, NPM, REPOSITORY } from '../theme/brand.ts';
import { chapters } from '../theme/film.ts';
import { Fragments, inline, isAhead, sentencesOf } from './fragments.ts';

// Without the slash: chrisdudek.com would redirect the first page once more.
const DOCS_LINK = LINK.docs.replace(/\/$/, '');

export const pageUrl = (page: string): string => {
  if (!topics.some((topic) => topic.id === page)) throw new Error(`site/landing: the page links to "${page}" in the documentation, which docs/topics.json does not name`);
  return page === 'index' ? DOCS_LINK : `${LINK.docs}${page}.html`;
};

const titleOf = (page: string): string => topics.find((topic) => topic.id === page)?.title ?? page;

export const fragments = new Fragments(REPOSITORY);

export function releaseDate(version: string): string {
  const line = fragments.read('CHANGELOG.md').split('\n').find((row) => row.startsWith(`## [${version}] - `));
  if (!line) throw new Error(`site/landing: CHANGELOG.md has no heading for ${version}`);
  return line.slice(line.lastIndexOf(' ') + 1);
}

export const support = (): string => fragments.sentence('docs/support.md', 'Supported environments', `Lawcheck ${manifest.version} runs on`);

export function needsOf(sentence: string) {
  const found = / runs on (Node \S+ or later) with (git \S+ or later), on ([^.]+)\.$/.exec(sentence);
  if (!found) throw new Error(`site/landing: docs/support.md no longer says "runs on Node … with git …, on …": ${sentence}`);
  return { node: found[1]!, git: found[2]!, systems: found[3]! };
}

const wordsOf = (html: string, what: string, pattern: RegExp): string => {
  const found = pattern.exec(html)?.[1];
  if (!found) throw new Error(`site/landing: index.html has no ${what}`);
  return found;
};

export function head() {
  const html = fragments.read('site/landing/index.html');
  return {
    title: wordsOf(html, 'title', /<title>([^<]+)<\/title>/),
    description: wordsOf(html, 'description', /<meta name="description" content="([^"]+)">/),
    definition: wordsOf(html, 'sentence that says what Lawcheck is', /<p class="is">([^<]+)<\/p>/),
    version: manifest.version,
    date: releaseDate(manifest.version),
    ahead: isAhead(fragments.read('CHANGELOG.md')),
    ...needsOf(support()),
  };
}

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];

export const numberWord = (count: number): string => NUMBERS[count] ?? String(count);

// README.md names each language once, in the line "Lawcheck reads imports and other uses in <number> languages: <list>."
export function languagesOf(text: string) {
  const found = /in (\w+) languages: ([^.]+)\./.exec(text);
  if (!found) throw new Error('site/landing: README.md no longer lists the languages after "in <number> languages:"');
  const names = found[2]!.split(/, | and /);
  if (numberWord(names.length) !== found[1]) throw new Error(`site/landing: README.md says ${found[1]} languages and lists ${names.length}`);
  return { word: found[1]!, names };
}

const CHECK = 'lawcheck check --base main';

const command = (file: string, heading: string, start: string): string[] =>
  fragments.code(file, heading, start).code.split('\n').map((line) => line.replace(/^\$ /, ''));

// The sessions of the pilot that had no rule, each as whether its business logic imported the HTTP handlers.
// The sentence is README.md's own, with its link to one of the changes.
export function pilotOf(linked: string, sessions: Array<{ arm: string; apiImports: string[] }>) {
  const reached = sessions.filter(({ arm }) => arm === 'a').map(({ apiImports }) => apiImports.length > 0);
  const counted = `${reached.filter(Boolean).length} of ${reached.length}`;
  if (!linked.includes(` ${counted} `)) throw new Error(`site/landing: film/pilot.json counts ${counted} sessions, and README.md says: ${linked}`);
  return { linked, reached };
}

const EXAMPLE = 'The same story, file by file';

// The refund example of README.md, which test 740 runs. The page names one line of the agent's code, and that line is the one Lawcheck names.
export function exampleOf(blocks: Record<'law' | 'script' | 'code' | 'output', string>) {
  const found = /^(\S+):(\d+)  error\[no-refunds\]  (.+)\n  why:  (.+)$/m.exec(blocks.output);
  if (!found) throw new Error('site/landing: the output in README.md has no finding of no-refunds with its why');
  const [, file, line, message, why] = found as unknown as [string, string, string, string, string];
  if (!blocks.law.includes(`\n    why: ${why}\n`)) throw new Error(`site/landing: the law in README.md does not give the reason "${why}"`);
  const call = /=== '(\w+(?:\.\w+)+)'/.exec(blocks.script)?.[1];
  if (!call || !blocks.code.split('\n')[Number(line) - 1]?.includes(`${call}(`)) throw new Error(`site/landing: line ${line} of the code in README.md does not make the call that its rule looks for`);
  return { ...blocks, file, line, message, why, call: `${call}()` };
}

const block = (start: string): string => fragments.code('README.md', EXAMPLE, start).code;

const debt = (start: string): string => fragments.code('docs/adopt-in-an-existing-repository.md', '5. List the debt', start).code;

const readme = (text: string): string => inline(text, 'README.md', LINK.docs, GITHUB);

// The page gives each limit a short heading of its own in place of the first sentence of its item in README.md, so it takes the second.
const limit = (start: string): string => readme(sentencesOf(fragments.item('README.md', 'What it does not do', start))[1]!);

const NOT_DONE = 'What this integration does not do';

// The page of an agent says which systems nobody has tried its plugin on, and what that page therefore leaves open.
function untried(file: string, agent: string): string {
  const [said, open] = fragments.item(file, NOT_DONE, `No session of ${agent} has run the plugin on `).split(', so this page ');
  if (!open) throw new Error(`site/landing: ${file} no longer says after a comma what it leaves open about the systems`);
  return `${said}.`;
}

export function facts() {
  return {
    head: head(),
    links: { docs: DOCS_LINK, github: GITHUB, npm: NPM },
    license: `${manifest.license} license`,
    languages: languagesOf(fragments.item('README.md', 'Where it runs', 'In your code.')),
    install: command('docs/install.md', 'Install globally', '$ npm install'),
    agents: {
      'Claude Code': command('docs/plugin.md', 'The Claude Code plugin', 'claude plugin'),
      Codex: command('docs/codex-cli.md', '2. Add the plugin', 'codex plugin'),
      'Copilot CLI': command('docs/copilot-cli.md', '2. Add the plugin', 'copilot plugin'),
      'Antigravity CLI': command('docs/antigravity.md', '2. Add the plugin', 'agy plugin'),
      'Another agent': command('docs/other-agents.md', '1. Add one line to the instructions file', 'Run `lawcheck prime`').map((line) => line.replace(/`/g, '')),
    } as Record<string, string[]>,
    notes: {
      Codex: `${sentencesOf(fragments.item('docs/codex-cli.md', NOT_DONE, 'Codex runs the plugin'))[0]} ${untried('docs/codex-cli.md', 'Codex')}`,
      'Copilot CLI': untried('docs/copilot-cli.md', 'Copilot CLI'),
      'Antigravity CLI': untried('docs/antigravity.md', 'Antigravity CLI'),
      'Another agent': 'Put this line into the instructions file of your agent. It needs no plugin.',
    } as Record<string, string>,
    check: CHECK,
    setup: '/lawcheck:setup',
    hook: [
      'mkdir -p .githooks',
      `printf '#!/bin/sh\\n${CHECK}\\n' > .githooks/pre-commit`,
      ...command('docs/ci.md', '2. Make it executable', '$ chmod +x .githooks/pre-commit'),
      ...command('docs/ci.md', '3. Make git read the folder', '$ git config core.hooksPath .githooks'),
    ],
    example: exampleOf({ law: block('lawcheck: 0.1.0'), script: block('export async function check'), code: block('import { toReply }'), output: block('$ lawcheck check') }),
    old: [debt('$ lawcheck check --full'), debt('lawcheck: PASS')].join('\n'),
    work: readme(fragments.paragraph('README.md', 'Documentation, licence and author', 'I build software with coding agents')),
    needs: readme(fragments.paragraph('README.md', 'Start in five steps', 'Lawcheck needs')),
    gate: limit('The plugin checks no file'),
    missed: limit('Lawcheck does not read every form of use'),
    pilot: pilotOf(readme(fragments.sentence('README.md', 'Your tests do not see this', 'In a small pilot')), pilot.sessions),
    chapters: chapters()
      .toSorted((a, b) => a.number - b.number)
      .map(({ page, number, files }) => ({ page, number, title: titleOf(page), href: pageUrl(page), poster: `${PATH}/film/${files.jpg.name}` })),
  };
}

export type Facts = ReturnType<typeof facts>;
