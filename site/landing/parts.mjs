// The pieces of the page that are drawn from facts: the example with its lines, the commands with a button that copies them, the choice of an agent and the tutorial.
import { AUTHOR } from '../theme/seo.mjs';
import { GITHUB } from '../theme/brand.ts';
import { numberWord } from './facts.ts';

export const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// A line too long for its panel goes on deeper than its own indent, and the styles know four depths.
const depth = (row) => Math.min(8, 2 * Math.floor(/^ */.exec(row)[0].length / 2));

// Each line keeps its line feed inside its own span, so that a copy or a reader without styles gets the text of the file.
function lines(text, { marked = () => false, numbered = false, draw = escape } = {}) {
  const rows = text.split('\n').map((row, at, all) => {
    const name = `l${depth(row) ? ` in${depth(row)}` : ''}${marked(row, at + 1) ? ' hit' : ''}`;
    return `<span class="${name}"${numbered ? ` data-n="${at + 1}"` : ''}>${draw(row)}${at + 1 < all.length ? '\n' : ''}</span>`;
  });
  return `<pre class="${numbered ? 'text numbered' : 'text'}"><code>${rows.join('')}</code></pre>`;
}

// A browser breaks a line after a hyphen. A name, a path or an option with one stays whole while it fits on a line of its own.
const whole = (text) => text.replace(/(?<![^ ])(?:[^ <>]*\w-\w[^ <>]*|--[\w-]+)/g, '<i>$&</i>');

const printed = (row) => whole(escape(row))
  .replace(/\bFAIL\b|error\[[\w-]+\]/g, '<b>$&</b>')
  .replace(/\bPASS\b/, '<b class="pass">$&</b>')
  .replace(/warning\[[\w-]+\]/g, '<b class="warns">$&</b>');

// On the first screen the rule breaks before what may be done, never inside it.
const large = (sentence) => escape(sentence).replace(/(\S+) (\S+) (\S+) (\S+) (\S+)$/, '$1&nbsp;$2 $3&nbsp;$4&nbsp;$5');

export function exampleParts({ law, script, code, output, file, line, message, why, call }) {
  const found = (row) => row.startsWith(`${file}:${line} `) || row.trim() === `why:  ${why}`;
  return {
    'example:rule': large(why),
    'example:why': escape(why),
    'example:file': escape(file),
    'example:line': line,
    'example:message': escape(message),
    'example:call': escape(call).replace(/\.(?=\w+\(\)$)/, '<wbr>.'),
    'example:law': lines(law, { marked: (row) => row.trim() === `why: ${why}` || row.includes('rules: [') }),
    'example:script': lines(script),
    'example:code': lines(code, { marked: (_, at) => at === Number(line), numbered: true }),
    'example:output': lines(output, { marked: found, draw: printed }),
  };
}

export function copied(commands, what) {
  const text = commands.map((command, at) => `<span class="l">${whole(escape(command))}${at + 1 < commands.length ? '\n' : ''}</span>`).join('');
  return `<div class="copy${commands.length > 1 ? ' many' : ''}"><pre><code>${text}</code></pre><button type="button" data-copy aria-label="Copy ${what}">Copy</button></div>`;
}

const NOTES = {
  Codex: 'Codex runs the hooks of a plugin only after you trust them in /hooks. Type that in Codex. No session of Codex has run this plugin on macOS or Windows yet.',
  'Copilot CLI': 'No session of Copilot CLI has run this plugin on macOS or Windows yet.',
  'Another agent': 'Put this line into the instructions file of your agent. It needs no plugin.',
};

// Radio buttons choose the agent, so the choice works without a script and with the arrow keys.
export function agentTabs(agents) {
  const all = Object.entries(agents).map(([name, commands], at) => ({ name, commands, id: `agent-${at + 1}`, on: at === 0 ? ' checked' : '' }));
  const heads = all.map(({ name, id, on }) => `<input type="radio" name="agent" id="${id}"${on}><label for="${id}">${escape(name)}</label>`);
  const text = ({ name, commands }) => copied(commands, name === 'Another agent' ? 'the line for the instructions file' : `the commands for ${name}`);
  const panel = (agent) => `<div class="tab" data-for="${escape(agent.name)}">${text(agent)}${NOTES[agent.name] ? `<p class="hint">${NOTES[agent.name]}</p>` : ''}</div>`;
  return `${heads.join('')}${all.map(panel).join('')}`;
}

export function tutorial(chapters) {
  if (chapters.length === 0) return '';
  const card = ({ page: id, number, title, href, poster }) =>
    `<a id="tutorial-${id}" class="chapter" href="${href}"><img alt="" loading="lazy" src="${poster}" width="1920" height="1080"><span>${escape(title)}</span><small>Chapter ${number}</small></a>`;
  const count = numberWord(chapters.length);
  const big = `${count[0].toUpperCase()}${count.slice(1)} ${chapters.length === 1 ? 'chapter' : 'chapters'}, each a real session.`;
  return `<section class="field white" id="tutorial" aria-labelledby="tutorial-title"><h2 id="tutorial-title">The tutorial.</h2><p class="big">${big}</p><div class="chapters">${chapters.map(card).join('')}</div></section>`;
}

const AHEAD = (version) =>
  `<p class="ahead">This page already describes the next release. The <a href="${GITHUB}/blob/main/CHANGELOG.md">changelog</a> lists under Unreleased what ${version} does not have.</p>`;

export function factParts(shown) {
  const { 'Claude Code': claude, Codex: codex, 'Copilot CLI': copilot, 'Another agent': other } = shown.agents;
  return {
    ...exampleParts(shown.example),
    install: copied(shown.install, 'the install command'),
    agents: agentTabs(shown.agents),
    setup: copied([shown.setup], 'the setup command'),
    hook: copied(shown.hook, 'the commands for the git hook'),
    guard: `${shown.check} || exit 1`,
    old: lines(shown.old, { draw: printed }),
    other: escape(other.join(' ')),
    version: `<span class="version">${shown.head.version}</span>`,
    ahead: shown.head.ahead ? AHEAD(shown.head.version) : '',
    license: shown.license,
    languages: shown.languages.word,
    'language-names': shown.languages.names.map((name) => `<span>${escape(name)}</span>`).join(', '),
    systems: shown.head.systems,
    needs: shown.needs,
    gate: shown.gate,
    missed: shown.missed,
    work: shown.work,
    pilot: shown.pilot.linked,
    counted: `<b>${shown.pilot.reached.filter(Boolean).length}</b> of ${shown.pilot.reached.length}`,
    sessions: shown.pilot.reached.map((reached) => (reached ? '<i class="reached"></i>' : '<i></i>')).join(''),
    tutorial: tutorial(shown.chapters),
    author: `<a href="${AUTHOR.url}">${AUTHOR.name}</a>`,
    'llms:install': shown.install.join('\n'),
    'llms:claude': claude.join('\n'),
    'llms:codex': codex.join('\n'),
    'llms:copilot': copilot.join('\n'),
    'llms:other': other.join('\n'),
    definition: shown.head.definition,
    github: shown.links.github,
    issues: `${shown.links.github}/issues`,
    'llms:pages': `${shown.links.docs}llms.txt`,
    npm: shown.links.npm,
  };
}
