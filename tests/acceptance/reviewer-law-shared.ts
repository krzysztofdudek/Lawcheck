import assert from 'node:assert/strict';
import { findingLines } from './helpers.ts';

export function errorsOf(stdout: string): string[] {
  return stdout.split('\n').filter((line) => /(^|  )error\[[a-z0-9-]+\]  /.test(line));
}

export function replaceOnce(text: string, from: string, to: string): string {
  assert.ok(text.includes(from), `the text holds ${from}`);
  return text.replace(from, to);
}

export const notReviewedOf = (stdout: string) => findingLines(stdout).filter((line) => line.includes('[not-reviewed]'));

export const reviewOfF = (stdout: string) => stdout.split('\n').find((line) => line.startsWith('    clear-errors  ')) ?? '';

export const PAIR = '.lawcheck/rules/lib/spec-of.mjs';

export const refused = () => ({ status: 400, body: '{}' });
