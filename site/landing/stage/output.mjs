// What Lawcheck printed, as HTML: red for what it found with no model, violet for what a model found.
import { prose } from '../edits.mjs';

export const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const colored = (text) =>
  escape(text)
    .replace(/(error|warning)\[([\w-]+)\]/g, (code, level, rule) => `<b class="${rule === prose.rule ? 'judged' : level === 'warning' ? 'debt' : 'bad'}">${code}</b>`)
    .replace(/\bFAIL\b/g, '<b class="bad">$&</b>')
    .replace(/\bPASS\b/g, '<b class="good">$&</b>');

// One line is enough where the whole text stands elsewhere on the page.
export const finding = ({ command, output }) => ({ command, output: output.split('\n').find((row) => /error\[/.test(row)) ?? output });

export const printed = ({ command, output }) => `$ ${escape(command)}\n${colored(output)}`;
