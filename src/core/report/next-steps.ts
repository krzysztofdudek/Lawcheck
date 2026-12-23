import { CONFIG, LOCAL_CONFIG } from './paths.js';

// Every next step that ends in another command is written here, so the text an agent acts on has one form.
const CHECK = 'lawcheck check';

export function andThen(step: string, after: string): string {
  return `${step}, then ${after}`;
}

export function thenRun(step: string, command: string): string {
  return andThen(step, `run ${command}`);
}

export function thenCheck(step: string): string {
  return thenRun(step, CHECK);
}

// No type lists a rule about the whole project, so where such a rule spends too much, the step names the rule and never the types. What a rule is about is the user's to change.
export function thriftyRule(rule: string, step: string): string {
  return thenCheck(`make the rule ${rule} ${step}, or ask the user to change its scope`);
}

export function thenAgain(step: string, command: string): string {
  return thenRun(step, `lawcheck ${command} again`);
}

export function forCommand(text: string, command: string): string {
  if (command === 'check') return text;
  const said = `then run ${CHECK}`;
  const at = text.indexOf(said);
  if (at < 0) return text;
  const rest = text.slice(at + said.length).replace(/^ again/, '');
  return `${text.slice(0, at)}then run lawcheck ${command} again${rest.startsWith(';') ? rest : ''}`;
}

// For each reviewer setting in force, the file or the variable that set it; a setting with no entry has its default.
export type SettingPlaces = Partial<Record<string, string>>;

export interface Place {
  // Who takes a step on the setting: the files are the user's, and so are the limits of calls and of a prompt's size, which are money; another variable is the reader's own.
  ask: '' | 'ask the user to ';
  name: string;
}

export function placeOfSetting(key: string, from: SettingPlaces | undefined, note = ''): Place {
  const set = from?.[key];
  if (set !== undefined && set !== CONFIG && set !== LOCAL_CONFIG) {
    const costsMoney = key === 'max_calls' || key === 'max_chars';
    return { ask: costsMoney ? 'ask the user to ' : '', name: `${set}${note}` };
  }
  return { ask: 'ask the user to ', name: `reviewer.${key}${note} in ${set ?? CONFIG}` };
}

export function raiseStep(key: string, from: SettingPlaces | undefined, note = ''): string {
  const { ask, name } = placeOfSetting(key, from, note);
  return `${ask}raise ${name}`;
}

export function checkStep(key: string, from: SettingPlaces | undefined): string {
  const { ask, name } = placeOfSetting(key, from);
  return `${ask}check ${name}`;
}
