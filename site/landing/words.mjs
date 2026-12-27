// The words of the page: the day they last changed, how they are set, and the questions among them.
// The day stands in words.json with a hash of the words. Git cannot give it, because the deploy clones only the last commit.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const DATED = join(import.meta.dirname, 'words.json');

const decode = (text) => text.replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export const plain = (html) => decode(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

// The words a visitor reads, without the number of the release and the note that a release is due: a release alone changes no word of the page.
const OF_A_RELEASE = /<span class="version">[^<]*<\/span>|<p class="ahead">[\s\S]*?<\/p>|<footer class="cd-foot">[\s\S]*?<\/footer>/g;

export function wordsOf(html) {
  const body = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? '';
  const words = body.replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/g, ' ').replace(OF_A_RELEASE, '');
  return plain(words.replace(/<(?:p|h\d|li|dt|dd|div|summary|pre|br)\b/g, ' $&'));
}

export const hashOf = (words) => createHash('sha256').update(words).digest('hex').slice(0, 16);

export const dated = () => JSON.parse(readFileSync(DATED, 'utf8'));

export function dateProblems(html, { words, date }) {
  if (words === hashOf(wordsOf(html)) && /^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  return ['the words of the page changed since site/landing/words.json was written: run node site/landing/date.mjs, which writes the date of today'];
}

const LAST_SPACE = /\s(?=[^\s<>]*(?:<\/?(?:a|b|code|span|i)\b[^>]*>[^\s<>]*)*$)/;
const BLOCK = 'p|h1|h2|h3|dt|dd|li|summary';
const TEXTS = new RegExp(`(<(${BLOCK})\\b[^>]*>)((?:(?!</?(?:${BLOCK}|ul|ol|div|pre)\\b)[\\s\\S])*)(?=</\\2>)`, 'g');

// A line of one short word at the end of a text looks like a mistake, so the last two words stay together.
function tied(html) {
  return html.replace(TEXTS, (whole, open, _, text) => {
    const body = text.trimEnd();
    const at = body.search(LAST_SPACE);
    if (at < 0 || body.includes('&nbsp;')) return whole;
    const before = plain(body.slice(0, at)).split(' ').at(-1);
    const last = plain(body.slice(at));
    return before.length + last.length > 20 ? whole : `${open}${body.slice(0, at)}&nbsp;${body.slice(at + 1)}`;
  });
}

// Stands for a space of a command while the last words are tied, so whoever copies the command from the text gets plain spaces.
const KEPT = '\u0001';

// The longest command in a text that stays on one line, which fits the narrowest phone.
const SHORT = 27;

// Curly apostrophes in the text, and no line break inside a short command or after the dashes of an option. What is code keeps its own marks.
export function typeset(html) {
  const text = html.replace(/<(pre|code|script|style)\b[\s\S]*?<\/\1>|<[^>]+>|'/g, (found) => (found === "'" ? '’' : found));
  const whole = text.replace(/<code>[^<\n]*<\/code>/g, (code) => {
    const kept = code.replaceAll(' ', KEPT);
    return plain(code).length > SHORT ? kept.replace(/--[\w-]+/g, '<span>$&</span>') : kept.replace('<code>', '<code class="short">');
  });
  return tied(whole).replaceAll(KEPT, ' ');
}

// The questions of the page with their answers, as plain text, for the structured data.
export function questionsOf(html) {
  const list = /<div class="asked">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '';
  const found = list.matchAll(/<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g);
  return [...found].map(([, question, answer]) => ({ question: plain(question), answer: plain(answer) }));
}
