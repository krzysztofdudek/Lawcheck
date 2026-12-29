// The name in the bar of a block of code: the file the text before it names, else the terminal, else the language.
export interface Block {
  language: string;
  content: string;
  before: string;
}

export const TERMINAL = 'Terminal';

const LANGUAGES: Record<string, string> = { js: 'JavaScript', ts: 'TypeScript', yaml: 'YAML', json: 'JSON', sh: 'Shell', python: 'Python', text: 'Text' };
const ENDINGS: Record<string, RegExp> = {
  js: /[\w>-]\.[cm]?js$/,
  ts: /[\w-]\.[cm]?tsx?$/,
  yaml: /[\w-]\.ya?ml$/,
  json: /\.json$/,
  python: /\.py$/,
  text: /(^|\/)\.[\w.-]+$|\.\w+$/,
};
const LAW = '.lawcheck/law.yaml';
const CONFIG = '.lawcheck/config.yaml';

const TYPED = /^(\$|npm|claude|codex|copilot|agy) /;
// The name of a skill, which a reader types to the agent and not to a shell.
const ASKED = /^[/$]\w+:/;
const PRINTED = /^(usage|note|ok|lawcheck|Lawcheck)(: | {2})|^\S+:\d+ {2}(error|warning)\[/;

// The last sentence that names a file of the language is the nearest one; within it the first name is the file the sentence is about.
function named({ language, content, before }: Block): string | undefined {
  const ending = language === 'sh' && content.startsWith('#!') ? /^\.?[\w-]+\/[\w./-]+$/ : ENDINGS[language];
  if (ending === undefined) return undefined;
  for (const sentence of before.split(/(?<=[.:])\s+/).reverse()) {
    const names = [...sentence.matchAll(/`([^`\s*]+)`/g)].map((match) => match[1]!);
    const found = names.find((name) => ending.test(name));
    if (found !== undefined) return found;
  }
  return undefined;
}

// A block that starts with an indent shows lines out of the middle of the law, and no other file of these pages is quoted that way.
const isLaw = ({ language, content }: Block): boolean => language === 'yaml' && /^(lawcheck: |rules:|types:|signers:|\s)/.test(content);
const isConfig = ({ content }: Block): boolean => /^(reviewer|runner|memory):/.test(content);

export function labelOf(block: Block): string {
  if (block.language === 'output') return TERMINAL;
  if (block.language === 'text' && (TYPED.test(block.content) || PRINTED.test(block.content))) return TERMINAL;
  if (ASKED.test(block.content)) return 'Session';
  const name = named(block);
  if (isLaw(block)) return name?.endsWith('law.yaml') ? name : LAW;
  return name ?? (isConfig(block) ? CONFIG : LANGUAGES[block.language] ?? block.language);
}
