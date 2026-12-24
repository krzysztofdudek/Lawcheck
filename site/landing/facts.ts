import { join } from 'node:path';
import { parse } from 'yaml';
import topics from '../../docs/topics.json' with { type: 'json' };
import { GITHUB, LINK, manifest, NPM, REPOSITORY } from '../theme/brand.ts';
import { chapters } from '../theme/film.ts';
import { plain } from '../theme/describe.ts';
import { AUTHOR } from '../theme/seo.mjs';
import { Fragments, inline, isAhead } from './fragments.ts';

type Link = { text: string; page: string };
type Cell = { pro: string } | { con: string };
type Pane = { title: string; file: string };
export interface Copy {
  title: string;
  summary: string;
  skip: string;
  heroNote: string;
  facts: Array<{ label: string; text: string }>;
  why: { heading: string; head: string[]; rows: Array<{ label: string; cells: Cell[] }>; note: string; link: Link };
  law: {
    heading: string;
    law: Pane;
    code: Pane;
    rule: Pane;
    finding: Pane;
    show: string;
    hide: string;
    marks: Record<Mark, { node: string; says: string }>;
  };
  try: {
    heading: string;
    install: string;
    plugin: string;
    agents: Record<Agent, string>;
    notes: Record<Agent, string>;
    law: string;
    lawCommands: string[];
    lawNote: string;
    check: string;
    checkCommand: string;
    checkNote: string;
    hooks: string;
  };
  ci: { heading: string; command: string; note: string; link: Link; check: string; output: string[] };
  holds: { kicker: string; heading: string; cards: Array<{ title: string; text: string; page: string }> };
  measured: { before: string; count: string; after: string };
  tutorial: { kicker: string; heading: string; chapter: string; titles: Record<string, string> };
  limits: { heading: string; items: string[]; link: Link };
  footer: { license: string; ahead: string; docs: Link; github: string; npm: string; author: string };
  copy: string;
  copied: string;
  notFound: { heading: string; text: string; docs: Link; home: string };
}
type Mark = 'comment' | 'string' | 'call';
type Agent = 'claude' | 'codex' | 'copilot' | 'other';

export const pageUrl = (page: string): string => {
  if (!topics.some((topic) => topic.id === page)) throw new Error(`site/landing: index.md links to the page "${page}", which docs/topics.json does not name`);
  return page === 'index' ? LINK.docs : `${LINK.docs}${page}.html`;
};

export const fragments = new Fragments(REPOSITORY);

export function copyOf(): Copy {
  const text = fragments.read('site/landing/index.md');
  return parse(/^---\n([\s\S]*?)\n---/.exec(text)![1]!) as Copy;
}

export function releaseDate(version: string): string {
  const line = fragments.read('CHANGELOG.md').split('\n').find((row) => row.startsWith(`## [${version}] - `));
  if (!line) throw new Error(`site/landing: CHANGELOG.md has no heading for ${version}`);
  return line.slice(line.lastIndexOf(' ') + 1);
}

export const support = (): string => fragments.sentence('docs/support.md', 'Supported environments', `Lawcheck ${manifest.version} runs on`);

export function head() {
  const copy = copyOf();
  return {
    title: copy.title,
    description: plain(copy.summary),
    version: manifest.version,
    date: releaseDate(manifest.version),
    ahead: isAhead(fragments.read('CHANGELOG.md')),
    systems: /, on (.+)\.$/.exec(support())![1]!,
  };
}

const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function lawLine(line: string): string {
  const key = /^(\s*)([\w-]+)(:)(.*)$/.exec(line);
  return key ? `${key[1]}<span class="y">${escape(key[2]!)}</span>:<span class="s">${escape(key[4]!)}</span>` : escape(line);
}

export const ruleLine = (line: string): string =>
  escape(line)
    .replace(/\b(export|async|await|function|const|return|if)\b/g, '<span class="k">$1</span>')
    .replace(/('[^']*')/g, '<span class="s">$1</span>');

export const findingLine = (line: string): string => escape(line).replace(/\bFAIL\b|error\[[\w-]+\]/g, (match) => `<span class="f">${match}</span>`);

function linesWhere(lines: string[], what: string, test: (line: string, at: number) => boolean): number[] {
  const found = lines.flatMap((line, at) => (test(line, at) ? [at] : []));
  if (found.length === 0) throw new Error(`site/landing: the block of README.md has no line ${what}, which the finding lights`);
  return found;
}

export function panes(law: string[], rule: string[], finding: string[]) {
  const findings = finding.flatMap((line, at) => {
    const code = /\berror\[([\w-]+)\]/.exec(line)?.[1];
    if (code === undefined) return [];
    return [{ code, lines: finding[at + 1]?.startsWith('  why:') ? [at, at + 1] : [at] }];
  });
  const links: Record<string, { law: number[]; rule: number[] }> = {};
  for (const { code } of findings) {
    if (code === 'forbidden-use') links[code] = { law: linesWhere(law, 'may_use', (line) => /^\s+may_use:/.test(line)), rule: [] };
    else {
      const entry = linesWhere(law, `${code}:`, (line) => line.trim() === `${code}:`);
      const used = linesWhere(law, `that lists ${code}`, (line) => new RegExp(`^\\s+rules:.*\\b${code}\\b`).test(line));
      const finds = linesWhere(rule, 'that finds', (line) => /\.test\(|\.type === |\.slice\(.*=== |findings\.push\(/.test(line));
      links[code] = { law: [entry[0]!, entry[0]! + 1, ...used], rule: finds };
    }
  }
  const owner = new Map(findings.flatMap(({ code, lines }) => lines.map((at) => [at, code] as const)));
  return {
    law: law.map(lawLine),
    rule: rule.map(ruleLine),
    finding: finding.map((line, at) => ({ html: findingLine(line), link: owner.get(at) ?? '' })),
    links,
    first: findings[0]!.code,
  };
}

const KEYWORDS = /\b(import|from|export|async|await|function|return)\b(?![^<]*<\/span>)/g;

const codeWords = (html: string): string => html.replace(/("[^"]*")/g, '<span class="s">$1</span>').replace(KEYWORDS, '<span class="k">$1</span>');

// The labels beside the code follow from the example: the call is the one the rule compares with, and the call's line is the one the finding names.
export function codeRows(code: string[], rule: string[], finding: string[], file: string) {
  const named = rule.flatMap((line) => /=== '([\w.]+)'/.exec(line)?.[1] ?? []);
  const call = named.at(-1);
  if (call === undefined) throw new Error('site/landing: the rule of README.md compares with no call');
  const found = finding.flatMap((line) => {
    const match = /^(\S+):(\d+)  error\[([\w-]+)\]/.exec(line);
    return match && match[1] === file ? [{ at: Number(match[2]) - 1, code: match[3]! }] : [];
  });
  const quoted = new RegExp(`(["'\`])(?:(?!\\1).)*${call.replaceAll('.', '\\.')}`);
  const isComment = (line: string): boolean => /^\s*\/\//.test(line);
  const namedByRule = (at: number): boolean => found.some((one) => one.at === at && one.code !== 'forbidden-use');
  const comment = linesWhere(code, `of a comment that names ${call}`, (line) => isComment(line) && line.includes(call));
  const string = linesWhere(code, `of a string that names ${call}`, (line) => !isComment(line) && quoted.test(line));
  const calls = linesWhere(code, `that calls ${call} and that a finding names`, (line, at) => line.includes(call) && !quoted.test(line) && namedByRule(at));
  const marks = new Map<number, Mark>([[comment[0]!, 'comment'], [string[0]!, 'string'], [calls[0]!, 'call']]);
  return code.map((line, at) => {
    const plain = escape(line);
    const shown = isComment(line) ? `<span class="c">${plain}</span>` : codeWords(plain);
    const link = found.find((one) => one.at === at)?.code ?? '';
    const named = isComment(line) ? `${call}()` : call;
    return { number: at + 1, html: shown.replaceAll(named, `<b>${named}</b>`), mark: marks.get(at), link };
  });
}

function listItem(file: string, heading: string, start: string): string {
  const found = fragments.list(file, heading, 1).filter((item) => item.startsWith(start));
  if (found.length !== 1) throw new Error(`site/landing: ${file} has ${found.length} items under "${heading}" that start with "${start}", and the landing page pulls exactly one`);
  return found[0]!;
}

export function byline(text: string) {
  const at = text.indexOf(AUTHOR.name);
  if (at === -1) throw new Error(`site/landing: footer.author of index.md does not name ${AUTHOR.name}, the author of package.json, so the name cannot link to ${AUTHOR.url}`);
  return { before: text.slice(0, at), name: AUTHOR.name, href: AUTHOR.url, after: text.slice(at + AUTHOR.name.length) };
}

const md = (file: string) => (text: string) => inline(text, file, LINK.docs, GITHUB);
const readme = md('README.md');
const own = md('site/landing/index.md');
const link = (target: Link) => ({ text: target.text, href: pageUrl(target.page) });

function withLink(text: string, target: Link): string {
  const html = own(text);
  if (!html.includes('{link}')) throw new Error(`site/landing: index.md has no {link} in "${text}"`);
  return html.replace('{link}', `<a href="${pageUrl(target.page)}">${escape(target.text)}</a>`);
}

const lines = (heading: string, start: string) => fragments.code('README.md', heading, start).code.split('\n');
const command = (file: string, heading: string, start: string) =>
  fragments.code(file, heading, start).code.split('\n').map((line) => line.replace(/^\$ /, ''));
const kickerOf = (heading: string) => readme(fragments.heading('README.md', heading));

function comparison(copy: Copy) {
  const cellOf = (cell: Cell) => ('pro' in cell ? { pro: true, html: own(cell.pro) } : { pro: false, html: own(cell.con) });
  return {
    kicker: kickerOf('Why not `CLAUDE.md` or your linter'),
    heading: copy.why.heading,
    head: copy.why.head.map(own),
    rows: copy.why.rows.map((row) => ({ label: row.label, cells: row.cells.map(cellOf) })),
    note: withLink(copy.why.note, copy.why.link),
  };
}

function lawSection(copy: Copy) {
  const heading = 'A law, a rule and a finding';
  const code = lines(heading, 'import ');
  const rule = lines(heading, 'export async function check');
  const finding = lines(heading, '$ lawcheck check');
  const shown = panes(lines(heading, 'lawcheck: '), rule, finding);
  const rows = codeRows(code, rule, finding, copy.law.code.file);
  const order: Mark[] = ['comment', 'string', 'call'];
  const markOf = (kind: Mark) => ({ kind, ...copy.law.marks[kind], order: order.indexOf(kind) + 1 });
  const marked = rows.map((row) => ({ ...row, mark: row.mark && markOf(row.mark) }));
  return {
    kicker: kickerOf(heading),
    heading: copy.law.heading,
    punch: ['Three lines name', 'One sends'].map((start) => readme(fragments.sentence('README.md', heading, start))),
    titles: { law: copy.law.law, code: copy.law.code, rule: copy.law.rule, finding: copy.law.finding },
    show: copy.law.show,
    hide: copy.law.hide,
    panes: { ...shown, first: rows.find((row) => row.mark === 'call')!.link },
    code: marked,
    hint: readme(fragments.sentence('README.md', heading, 'The rule reads')),
  };
}

function agentCommands(id: Agent): string[] {
  if (id === 'claude') return command('docs/plugin.md', 'The Claude Code plugin', 'claude plugin');
  if (id === 'codex') return command('docs/codex-cli.md', '2. Add the plugin', 'codex plugin');
  if (id === 'copilot') return command('docs/copilot-cli.md', '2. Add the plugin', 'copilot plugin');
  return command('docs/other-agents.md', '1. Add one line to the instructions file', 'Run `lawcheck prime`').map((line) => line.replace(/`/g, ''));
}

function trySteps(copy: Copy) {
  const agentOf = (id: Agent) => ({ id, label: copy.try.agents[id], note: own(copy.try.notes[id]), commands: agentCommands(id) });
  return {
    kicker: kickerOf('Try it'),
    heading: copy.try.heading,
    install: { label: copy.try.install, commands: command('docs/install.md', 'Install globally', '$ npm install') },
    plugin: copy.try.plugin,
    agents: (['claude', 'codex', 'copilot', 'other'] as const).map(agentOf),
    law: { label: copy.try.law, commands: copy.try.lawCommands, note: own(copy.try.lawNote) },
    check: { label: copy.try.check, commands: [copy.try.checkCommand], note: own(copy.try.checkNote) },
    needs: readme(fragments.paragraph('README.md', 'Try it', 'Lawcheck needs')),
    hooks: own(copy.try.hooks),
  };
}

function ciSection(copy: Copy) {
  return {
    kicker: kickerOf('In CI'),
    heading: copy.ci.heading,
    command: copy.ci.command,
    note: withLink(copy.ci.note, copy.ci.link),
    check: copy.ci.check,
    output: copy.ci.output.map(findingLine),
  };
}

function holdsSection(copy: Copy) {
  const cardOf = (card: Copy['holds']['cards'][number]) => ({ title: card.title, text: own(card.text), href: pageUrl(card.page) });
  return { kicker: copy.holds.kicker, heading: copy.holds.heading, cards: copy.holds.cards.map(cardOf) };
}

function measuredSection(copy: Copy) {
  const measured = 'How I work';
  return {
    kicker: kickerOf(measured),
    why: readme(fragments.paragraph('README.md', measured, 'I build software')),
    before: own(copy.measured.before),
    count: copy.measured.count,
    after: own(copy.measured.after),
  };
}

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

function tutorialSection(copy: Copy) {
  const shown = chapters().toSorted((a, b) => a.number - b.number);
  const chapterCard = (chapter: (typeof shown)[number]) => {
    const title = copy.tutorial.titles[chapter.page];
    if (title === undefined) {
      throw new Error(`site/landing: index.md has no title under tutorial.titles for the chapter ${chapter.page}, which film/published.json lists`);
    }
    const label = copy.tutorial.chapter.replace('{n}', String(chapter.number));
    return { page: chapter.page, title, label, docs: pageUrl(chapter.page), poster: `/film/${chapter.files.jpg.name}` };
  };
  return {
    kicker: copy.tutorial.kicker,
    heading: copy.tutorial.heading.replace('{count}', NUMBERS[shown.length] ?? String(shown.length)),
    chapters: shown.map(chapterCard),
  };
}

function limitsSection(copy: Copy) {
  const itemOf = (item: string) => (item.includes('{link}') ? withLink(item, copy.limits.link) : own(item));
  return {
    kicker: kickerOf('Limits'),
    heading: copy.limits.heading,
    items: [readme(listItem('README.md', 'Limits', 'The plugin checks no file')), ...copy.limits.items.map(itemOf)],
  };
}

function footerSection(copy: Copy) {
  return {
    license: copy.footer.license,
    ahead: copy.footer.ahead.replace('{version}', manifest.version),
    docs: link(copy.footer.docs),
    github: copy.footer.github,
    npm: copy.footer.npm,
    author: byline(copy.footer.author),
  };
}

export function facts() {
  const copy = copyOf();

  return {
    copy: { skip: copy.skip, copy: copy.copy, copied: copy.copied, heroNote: copy.heroNote },
    links: { docs: LINK.docs, github: GITHUB, npm: NPM },
    head: head(),
    lead: readme(fragments.sentence('README.md', 'Lawcheck', 'Write your architecture rules')),
    facts: copy.facts.map((fact) => ({ label: fact.label, text: own(fact.text) })),
    why: comparison(copy),
    law: lawSection(copy),
    tryIt: trySteps(copy),
    ci: ciSection(copy),
    holds: holdsSection(copy),
    measured: measuredSection(copy),
    tutorial: tutorialSection(copy),
    limits: limitsSection(copy),
    footer: footerSection(copy),
  };
}

export type Facts = ReturnType<typeof facts>;

export function llms(shown: Facts = facts()): string {
  const copy = copyOf();
  const block = (commands: string[]): string[] => ['```', ...commands, '```'];
  return [
    '# Lawcheck',
    '',
    `> ${shown.head.description}`,
    '',
    ...copy.facts.map((fact) => `- ${fact.label}: ${plain(fact.text)}`),
    '',
    `## ${shown.tryIt.install.label}`,
    '',
    ...block(shown.tryIt.install.commands),
    '',
    `## ${shown.tryIt.plugin}`,
    '',
    ...shown.tryIt.agents.flatMap((agent) => [`### ${agent.label}`, '', plain(copy.try.notes[agent.id]), '', ...block(agent.commands), '']),
    '## Links',
    '',
    `- [${shown.footer.docs.text}](${shown.footer.docs.href})`,
    `- [${shown.footer.github}](${shown.links.github})`,
    `- [${shown.footer.npm}](${shown.links.npm})`,
    '',
  ].join('\n');
}

export const watched = ['README.md', 'CHANGELOG.md', 'package.json', 'docs/*.md', 'docs/topics.json', 'site/landing/index.md', 'film/published.json'].map((path) => join(REPOSITORY, path));
