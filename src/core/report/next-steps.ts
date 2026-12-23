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

interface Asker {
  // How the step that asks the user names the types whose files the rule gets, or null for a rule about the whole project, which no type lists.
  types: string | null;
  // The words for the code that asked, which the reader may change so that it does without the file.
  code: string;
}

function askerOf(what: string): Asker | null {
  const asker = / for the (script rule|companion of the reviewer rule|project-wide rule) ([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(what);
  if (asker === null) return null;
  const [, kind, rule] = asker;
  const types = kind === 'project-wide rule' ? null : `the types that list the rule ${rule}`;
  return { types, code: `the ${kind === 'companion of the reviewer rule' ? 'companion of the ' : ''}rule ${rule}` };
}

function oneOf(ways: (string | null)[]): string {
  const given = ways.filter((way) => way !== null);
  const last = given.pop() ?? '';
  return given.length === 0 ? last : `${given.join(', ')}, or ${last}`;
}

// The next step where no one file is too much for the step, and all of them are. Another way is one the reader may take without the user, so it stands before what only the user decides.
export function lessOfAll(what: string, otherWay: string | null = null): string {
  const asker = askerOf(what);
  if (asker?.types === null) return oneOf([`keep ${asker.code} from reading so much`, otherWay]);
  return oneOf([otherWay, `ask the user to narrow ${asker?.types ?? 'the types whose may_use is in force'} in .lawcheck/law.yaml`]);
}

// The next step where one file is too much for the step that reads it. The name of the step says which rule asked, and so whose code could do without the file.
export function withoutFile(file: string, what: string, otherWay: string | null = null): string {
  if (what.startsWith('reading what')) {
    return oneOf([otherWay, `ask the user to keep ${file} out of the files git lists here (git rm --cached, and a line in .gitignore), since Lawcheck reads it for what it declares`]);
  }
  const asker = askerOf(what);
  const call = /^(?:reading|resolving) the (tree|uses)\b/.exec(what)?.[1];
  if (asker?.types === null) {
    const asked = call ?? (what.startsWith(`reading ${file} `) ? 'read' : null);
    return oneOf([`keep ${asker.code} from ${asked === null ? 'reading' : `calling ${asked}() on`} ${file}`, otherWay]);
  }
  // Only explain --tree reads a tree no rule asked for, and it reads any file, whatever its type.
  if (what.startsWith('printing the tree') || (call === 'tree' && asker === null)) return oneOf(['take a smaller file of the same language', otherWay]);
  if (call === undefined && asker === null) {
    return oneOf([otherWay, `ask the user to leave ${file} out of the types with a pattern that starts with ! in .lawcheck/law.yaml`]);
  }
  const ownWay = asker === null || call === undefined ? null : `keep ${asker.code} from calling ${call}() on ${file}`;
  return oneOf([ownWay, otherWay, `ask the user to leave ${file} out of ${asker?.types ?? 'the types whose may_use is in force'}`]);
}
