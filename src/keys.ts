import { Keys } from './app/keys.js';

// A thread of the tool runs one command, so it holds one set of keys.
export const keys = new Keys();

export const { hide, hiddenJson, use: useKeys } = keys;
