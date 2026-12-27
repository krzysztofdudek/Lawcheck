import type { MarkdownOptions } from 'vitepress';
import { depth, printed } from '../theme/printed.mjs';
import { labelOf, TERMINAL } from './labels.ts';

type Md = Parameters<NonNullable<MarkdownOptions['config']>>[0];
type Rule = Parameters<Md['core']['ruler']['push']>[1];
type State = Parameters<Rule>[0];
type Token = State['tokens'][number];

export interface PageRead {
  slug: string;
  outline: Array<{ title: string; link: string }>;
  next?: string;
}

// What the text of each page says about the page, by its id. A page is rendered before VitePress asks for its data.
export const read = new Map<string, PageRead>();

export const pageId = (relativePath: string): string => relativePath.replace(/\.md$/, '');

const wordsOf = (token: Token | undefined): string =>
  (token?.children ?? []).filter((t) => t.type === 'text' || t.type === 'code_inline').map((t) => t.content).join('').trim();

function outlineOf(tokens: Token[]): PageRead['outline'] {
  return tokens.flatMap((token, index) => {
    const id = token.attrGet('id');
    if (token.type !== 'heading_open' || token.tag !== 'h2' || !id) return [];
    return [{ title: wordsOf(tokens[index + 1]), link: `#${id}` }];
  });
}

// The band above the text shows the title, so the text starts after it.
function takeTitle(tokens: Token[]): string {
  const at = tokens.findIndex((token) => token.type === 'heading_open' && token.tag === 'h1');
  if (at < 0) return '';
  return tokens.splice(at, 3)[0]!.attrGet('id') ?? '';
}

// The last line of a page names the next one for a reader of the terminal; on the site a button says it.
function takeNext(tokens: Token[]): string | undefined {
  const line = /^Next: \[[^\]]+\]\(([\w-]+)\.md\)$/.exec(tokens.at(-2)?.content ?? '');
  if (line === null) return undefined;
  tokens.splice(-3, 3);
  return line[1];
}

function numberSteps(state: State): void {
  state.tokens.forEach((token, index) => {
    const first = state.tokens[index + 1]?.children?.[0];
    const step = token.type === 'heading_open' && first?.type === 'text' ? /^(\d+)\. /.exec(first.content) : null;
    if (step === null) return;
    const digit = new state.Token('html_inline', '', 0);
    digit.content = `<span class="step">${step[1]}.</span> `;
    first!.content = first!.content.slice(step[0].length);
    state.tokens[index + 1]!.children!.unshift(digit);
  });
}

// A bare address in the text becomes a link that reads as an address and not as code.
function nameAddresses(tokens: Token[]): void {
  for (const { children } of tokens) {
    children?.forEach((token, index) => {
      if (token.type === 'link_open' && token.info === 'auto') children[index + 1]!.content = children[index + 1]!.content.replace(/^https:\/\//, '');
    });
  }
}

// A link to another page is written `page.md`, and VitePress keeps it relative. The first page under a path is read without a slash at its end, where such a link would leave the path, so it starts at the root of the site.
function rootLinks(tokens: Token[]): void {
  for (const { children } of tokens) {
    for (const token of children ?? []) {
      const href = token.type === 'link_open' ? token.attrGet('href') : null;
      if (href !== null && /^[\w-]+\.md(#|$)/.test(href)) token.attrSet('href', `/${href}`);
    }
  }
}

function nameBlocks(tokens: Token[]): void {
  const shown = tokens.filter((token) => token.type !== 'html_block');
  shown.forEach((token, index) => {
    if (token.type !== 'fence') return;
    const language = token.info.trim();
    const last = shown[index - 1];
    const before = last?.type === 'paragraph_close' ? shown[index - 2]!.content : '';
    const label = labelOf({ language, content: token.content, before });
    const terminal = label === TERMINAL;
    const goesOn = language === 'output' && last?.type === 'fence' && last.meta?.terminal === true;
    token.meta = { label, terminal, goesOn, output: language === 'output' };
    if (language === 'output') token.info = 'text';
  });
}

// The roles keep a table a table for a screen reader where a phone shows its rows as a list.
const ROLES: Record<string, string> = { table_open: 'table', thead_open: 'rowgroup', tbody_open: 'rowgroup', tr_open: 'row', th_open: 'columnheader', td_open: 'cell' };
const LONGEST_NAME = 14;

const longestWord = (text: string): number => Math.max(0, ...text.split(/[\s-]/).map((word) => word.length));

// Beside three columns, or beside a long name, a phone has no room for a sentence. Such a row is a list there, and each cell says its column.
function nameCells(tokens: Token[]): void {
  let columns: string[] = [];
  let table: Token | undefined;
  let column = 0;
  tokens.forEach((token, index) => {
    if (ROLES[token.type]) token.attrSet('role', ROLES[token.type]!);
    if (token.type === 'table_open') [table, columns] = [token, []];
    if (token.type === 'tr_open') column = 0;
    if (token.type === 'th_open' && columns.push(wordsOf(tokens[index + 1])) > 2) table!.attrSet('class', 'wide');
    if (token.type !== 'td_open') return;
    for (const child of tokens[index + 1]?.children ?? []) if (child.type === 'code_inline') child.meta = { cell: true };
    if (column === 0 && longestWord(wordsOf(tokens[index + 1])) > LONGEST_NAME) table!.attrSet('class', 'wide');
    token.attrSet('data-column', columns[column++] ?? '');
  });
}

// A flag never breaks after its first hyphen, and a short name stays on one line of the text.
const nameWord = (word: string): string =>
  /^\[?-/.test(word) ? `<span class="flag">${word}</span>` : /-/.test(word) && word.length < 25 ? `<span class="short">${word}</span>` : word;

// In a table a path or a name with dots goes on in the next line after one of its parts, so that a narrow column stays in the page.
const partWord = (word: string): string => nameWord(word).replace(/(?<=\w[/._])(?=\w)/g, '<wbr>');

const keepFlags = (html: string): string => html.replace(/(?<![\w-])\[?--[a-z][\w-]*/g, '<span class="flag">$&</span>');

// Shiki sets the line feed between the lines. Inside its line, a line can be a block of its own, and a copy still holds the text of the file.
function linesOf(html: string, content: string, terminal: boolean): string {
  const rows = content.split('\n');
  let at = 0;
  const rowOf = (inner: string): string => {
    const row = rows[at++] ?? '';
    const typed = terminal && row.startsWith('$ ') ? ' typed' : '';
    return `<span class="line in${depth(row)}${typed}">${terminal ? keepFlags(printed(inner)) : inner}`;
  };
  return html
    .replace(/<\/span>\n(?=<span class="line">)/g, '\n</span>')
    .replace(/<span class="line">([^]*?)(?=<span class="line">|<\/code>)/g, (_, inner: string) => rowOf(inner));
}

// The class of a shell makes the copy button of VitePress leave out the prompt.
function dress(html: string, token: Token): string {
  const { label, terminal, goesOn, output } = token.meta;
  const names = [terminal && 'terminal', terminal && !output && 'language-shell', goesOn && 'goes-on'].filter(Boolean);
  const dressed = linesOf(html, token.content, terminal)
    .replace(/^<div class="([^"]*)"/, (_, own: string) => `<div class="${[own, ...names].join(' ')}"`)
    .replace(/<span class="lang">[^<]*<\/span>/, () => (goesOn ? '' : `<span class="lang">${escapeHtml(label)}</span>`))
    .replace(/ tabindex="0"/, '');
  return output ? dressed.replace(/<button title="[^"]*" class="copy"><\/button>/, '') : dressed;
}

const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const inSearch = (env: { search?: boolean }): boolean => env.search === true;

type Drawn = Parameters<NonNullable<Md['renderer']['rules'][string]>>;

function redraw(md: Md, kind: 'code_inline' | 'fence', change: (html: string, token: Token) => string): void {
  const draw = md.renderer.rules[kind]!;
  md.renderer.rules[kind] = (...given: Drawn) => {
    const [tokens, index, , env] = given;
    const html = draw(...given);
    return inSearch(env) ? html : change(html, tokens[index]!);
  };
}

export function dressMarkdown(md: Md): void {
  md.core.ruler.push('lawcheck-page', (state) => {
    if (inSearch(state.env)) return true;
    const outline = outlineOf(state.tokens);
    read.set(pageId(state.env.relativePath), { slug: takeTitle(state.tokens), outline, next: takeNext(state.tokens) });
    numberSteps(state);
    nameAddresses(state.tokens);
    rootLinks(state.tokens);
    nameBlocks(state.tokens);
    nameCells(state.tokens);
    return true;
  });
  redraw(md, 'code_inline', (html, token) => {
    const draw = token.meta?.cell ? partWord : nameWord;
    return html.replace(/(?<=>)[^<]+(?=<\/code>)/, (words) => words.split(' ').map(draw).join(' '));
  });
  redraw(md, 'fence', dress);
  // VitePress draws this tag as fixed text, which drops the class and the role.
  md.renderer.rules.table_open = (...[tokens, index, options, , self]: Drawn) => self.renderToken(tokens, index, options);
}
