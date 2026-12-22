import { CONFIG, LOCAL_CONFIG } from './paths.js';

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
