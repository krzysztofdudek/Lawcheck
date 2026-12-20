import type { Hide } from '../core/review/masking.js';
import { plain } from '../core/text/escapes.js';

// A text from outside Lawcheck as one line of the output may hold it: its keys hidden, its control characters escaped.
export type Shown = (text: string) => string;

export interface Printing {
  json: boolean;
  hide: Hide;
}

export function shownWith(hide: Hide): Shown {
  return (text) => plain(hide(text));
}

export function shownPlace(file: string, line: number | null | undefined, shown: Shown): string {
  return line === null || line === undefined ? shown(file) : `${shown(file)}:${line}`;
}

export function documentOf(value: unknown): string {
  return JSON.stringify(value, null, 2) + '\n';
}
