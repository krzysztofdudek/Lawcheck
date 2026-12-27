import { documentOf } from './safe.js';

export interface Topic {
  id: string;
  title: string;
  section: string;
}

export function topicList(list: Topic[]): string {
  const lines = [`lawcheck docs: ${list.length} topics; lawcheck docs <topic> prints one`];
  for (const section of new Set(list.map((t) => t.section))) {
    lines.push('', section, ...list.filter((t) => t.section === section).map((t) => `  ${t.id}  ${t.title}`));
  }
  return lines.join('\n') + '\n';
}

const CODE_OR_LINK = /(`+)[\s\S]*?\1|\[([^\]]+)\]\(([a-z0-9-]+)\.md(#[^)\s]*)?\)/g;

export function forTerminal(text: string, ids: string[]): string {
  let fenced = false;
  return text
    .split('\n')
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      if (fenced) return line;
      return line.replace(CODE_OR_LINK, (found, code: string | undefined, label: string, id: string) =>
        code === undefined && ids.includes(id) ? `${label} (lawcheck docs ${id})` : found,
      );
    })
    .join('\n');
}

// Claude Code reads 30,000 characters of one command's output back into the result; past that an agent gets a file and its first 2 KB.
export const PRINTED_CHARS = 30_000;
const WHOLE_CHANGELOG = 'The older releases are not printed here. The whole changelog is in `docs/changelog.md` of the installed package and at https://chrisdudek.com/toolbox/lawcheck/docs/changelog.html.';

export function fitChangelog(text: string, limit: number = PRINTED_CHARS): string {
  if ([...text].length <= limit) return text;
  const lines = text.split('\n');
  const starts: number[] = [];
  let fenced = false;
  lines.forEach((line, at) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    else if (!fenced && line.startsWith('## ')) starts.push(at);
  });
  const next = /\n(Next: [^\n]+)\n*$/.exec(text);
  const end = next === null ? '' : `\n${next[1]}\n`;
  const cut = (sections: number): string => `${lines.slice(0, starts[sections]).join('\n').replace(/\n*$/, '')}\n\n${WHOLE_CHANGELOG}\n${end}`;
  if (starts.length < 2) return text;
  let kept = 1;
  while (kept + 1 < starts.length && [...cut(kept + 1)].length <= limit) kept += 1;
  return cut(kept);
}

export function topicsJson(list: Topic[]): string {
  return documentOf({ schema: 'lawcheck-docs/0', topics: list.map((t) => ({ id: t.id, title: t.title })) });
}

export function pageJson({ id, title }: Topic, text: string): string {
  return documentOf({ schema: 'lawcheck-docs/0', id, title, text });
}

export function pageText({ id }: Topic, text: string, list: Topic[]): string {
  const printed = forTerminal(text, list.map((t) => t.id));
  return id === 'changelog' ? fitChangelog(printed) : printed;
}
