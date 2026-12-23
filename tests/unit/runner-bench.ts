import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tools } from '../../dist/thread.js';
import { lateBy } from '../harness/time.ts';

export const { record, rules } = tools;
export const runRule = rules.runRule.bind(rules);

export function file(path: string, lines: string[]) {
  return { path, type: { id: 'source' }, rules: [], text: lines.join('\n') + '\n', lines } as never;
}

export async function withRule(source: string, body: (root: string, ruleFile: string) => Promise<void>): Promise<void> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'lawcheck-runner-')));
  try {
    mkdirSync(join(root, '.lawcheck/rules'), { recursive: true });
    const ruleFile = join(root, '.lawcheck/rules/r.mjs');
    writeFileSync(ruleFile, source);
    await body(root, ruleFile);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

export const filesOf = new Map([['source', ['a.ts', 'b.ts']]]);

export function serving(answer: (what: string, path: string) => unknown, waitMs = 0) {
  const asked: string[] = [];
  const serve = async (what: 'tree' | 'uses', asking: { path: string }) => {
    asked.push(`${what} ${asking.path}`);
    if (waitMs > 0) await lateBy(waitMs);
    return answer(what, asking.path) as never;
  };
  return { asked, serve };
}
