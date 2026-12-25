import pilot from '../../film/pilot.json' with { type: 'json' };
import topics from '../../docs/topics.json' with { type: 'json' };
import { CANONICAL, GITHUB, LINK, manifest, NPM, REPOSITORY } from '../theme/brand.ts';
import { chapters } from '../theme/film.ts';
import { AUTHOR } from '../theme/seo.mjs';
import { Fragments, inline, isAhead, sentencesOf } from './fragments.ts';

export const pageUrl = (page: string): string => {
  if (!topics.some((topic) => topic.id === page)) throw new Error(`site/landing: the page links to "${page}" in the documentation, which docs/topics.json does not name`);
  return page === 'index' ? LINK.docs : `${LINK.docs}${page}.html`;
};

const titleOf = (page: string): string => topics.find((topic) => topic.id === page)?.title ?? page;

export const fragments = new Fragments(REPOSITORY);

export function releaseDate(version: string): string {
  const line = fragments.read('CHANGELOG.md').split('\n').find((row) => row.startsWith(`## [${version}] - `));
  if (!line) throw new Error(`site/landing: CHANGELOG.md has no heading for ${version}`);
  return line.slice(line.lastIndexOf(' ') + 1);
}

export const support = (): string => fragments.sentence('docs/support.md', 'Supported environments', `Lawcheck ${manifest.version} runs on`);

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
    version: manifest.version,
    date: releaseDate(manifest.version),
    ahead: isAhead(fragments.read('CHANGELOG.md')),
    systems: /, on (.+)\.$/.exec(support())![1]!,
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

const command = (file: string, heading: string, start: string): string[] =>
  fragments.code(file, heading, start).code.split('\n').map((line) => line.replace(/^\$ /, ''));

// The sessions of the pilot that had no rule, each as whether its business logic imported the HTTP handlers.
// The sentence is README.md's own. `linked` keeps its link to one of the changes, and `sentence` leaves out the brackets that hold it.
export function pilotOf(linked: string, sessions: Array<{ arm: string; apiImports: string[] }>) {
  const reached = sessions.filter(({ arm }) => arm === 'a').map(({ apiImports }) => apiImports.length > 0);
  const counted = `${reached.filter(Boolean).length} of ${reached.length}`;
  if (!linked.includes(` ${counted} `)) throw new Error(`site/landing: film/pilot.json counts ${counted} sessions, and README.md says: ${linked}`);
  return { linked, sentence: linked.replace(/ \(<a [^>]*>[^<]*<\/a>\)/, ''), reached };
}

const readme = (text: string): string => inline(text, 'README.md', LINK.docs, GITHUB);

// The forms of use that Lawcheck misses, without the sentences that lead a reader of the terminal to a command.
const missed = (): string => readme(sentencesOf(fragments.item('README.md', 'Limits', 'Lawcheck does not read every form of use')).slice(0, 2).join(' '));

export function facts() {
  return {
    head: head(),
    links: { docs: LINK.docs, github: GITHUB, npm: NPM },
    license: `${manifest.license} license`,
    languages: languagesOf(fragments.item('README.md', 'One law holds uses, rules, debt and waivers', 'Uses.')),
    install: command('docs/install.md', 'Install globally', '$ npm install'),
    agents: {
      'Claude Code': command('docs/plugin.md', 'The Claude Code plugin', 'claude plugin'),
      Codex: command('docs/codex-cli.md', '2. Add the plugin', 'codex plugin'),
      'Copilot CLI': command('docs/copilot-cli.md', '2. Add the plugin', 'copilot plugin'),
      'Another agent': command('docs/other-agents.md', '1. Add one line to the instructions file', 'Run `lawcheck prime`').map((line) => line.replace(/`/g, '')),
    } as Record<string, string[]>,
    hook: [
      ...command('docs/ci.md', '2. Make it executable', '$ chmod +x .githooks/pre-commit'),
      ...command('docs/ci.md', '3. Make git read the folder', '$ git config core.hooksPath .githooks'),
    ],
    needs: readme(fragments.paragraph('README.md', 'Try it', 'Lawcheck needs')),
    gate: readme(fragments.item('README.md', 'Limits', 'The plugin checks no file')),
    missed: missed(),
    pilot: pilotOf(readme(fragments.sentence('README.md', 'How I work', 'In a small pilot')), pilot.sessions),
    chapters: chapters()
      .toSorted((a, b) => a.number - b.number)
      .map(({ page, number, files }) => ({ page, number, title: titleOf(page), href: pageUrl(page), poster: `/film/${files.jpg.name}` })),
  };
}

export type Facts = ReturnType<typeof facts>;

interface PageFacts {
  author: { name: string; page: string };
  commands: { install: string };
  languages: string[];
  links: Record<'docs' | 'github' | 'npm' | 'changelog', string>;
  product: { name: string; license: string };
}

// The files of page/facts/ are part of what record.mjs records, so the build does not write them. It stops when one of them says something else than the repository.
export function pageFactProblems(own: PageFacts, shown: Pick<Facts, 'license' | 'languages' | 'install'>): string[] {
  const wanted: Array<[file: string, says: unknown, repository: unknown]> = [
    ['author.js', own.author, { name: AUTHOR.name, page: AUTHOR.url }],
    ['commands.js', [own.commands.install], shown.install],
    ['languages.js', own.languages, shown.languages.names],
    ['links.js', own.links, { docs: CANONICAL.docs, github: GITHUB, npm: NPM, changelog: `${CANONICAL.docs}changelog.html` }],
    ['product.js', own.product.license, shown.license],
  ];
  return wanted
    .filter(([, says, repository]) => JSON.stringify(says) !== JSON.stringify(repository))
    .map(([file, says, repository]) => `page/facts/${file} says ${JSON.stringify(says)}, and the repository says ${JSON.stringify(repository)}: change the file, then run node site/landing/record.mjs`);
}
