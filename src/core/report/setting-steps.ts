import { CONFIG, LOCAL_CONFIG } from './paths.js';

// For each reviewer setting in force, the file or the variable that set it; a setting with no entry has its default.
export type SettingPlaces = Partial<Record<string, string>>;

export interface Place {
  // Who takes a step on the setting: config.yaml is the user's, and a variable or the config of one machine is the reader's own.
  ask: '' | 'ask the user to ';
  name: string;
}

export function placeOfSetting(key: string, from: SettingPlaces | undefined, note = ''): Place {
  const set = from?.[key];
  if (set === LOCAL_CONFIG) return { ask: '', name: `reviewer.${key}${note} in ${LOCAL_CONFIG}` };
  if (set !== undefined && set !== CONFIG) return { ask: '', name: `${set}${note}` };
  return { ask: 'ask the user to ', name: `reviewer.${key}${note} in ${CONFIG}` };
}

export function raiseStep(key: string, from: SettingPlaces | undefined, note = ''): string {
  const { ask, name } = placeOfSetting(key, from, note);
  return `${ask}raise ${name}`;
}

export function checkStep(key: string, from: SettingPlaces | undefined): string {
  const { ask, name } = placeOfSetting(key, from);
  return `${ask}check ${name}`;
}
