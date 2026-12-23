import { mock } from 'node:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tools } from '../../dist/thread.js';
import type { Serve } from '../../dist/core/doors/rules.js';
import { inTemp, newRepository } from '../acceptance/helpers.ts';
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

// Three rules that take long enough for each to get a runner of its own, and name the process that judged the file.
export const HELD = 'await new Promise((done) => setTimeout(done, 250)); return [{ message: String(process.pid) }];';

export interface OfThree {
  judgedBy(text: string, serve?: Serve): Promise<Set<string | undefined>>;
  steps: string[];
}

export async function withThreeRules(body: string, work: (of: OfThree) => Promise<void>): Promise<void> {
  await inTemp(async (dir) => {
    const ids = ['one', 'two', 'three'];
    const rule = `export async function check({ files: [file] }) { ${body} }\n`;
    const root = newRepository(dir, Object.fromEntries(ids.map((id) => [`.lawcheck/rules/${id}.mjs`, rule])));
    const steps: string[] = [];
    mock.method(record, 'step', (_what: string, file = '') => void steps.push(file));
    const runners = rules.open(3);
    const judgedBy: OfThree['judgedBy'] = async (text, serve) => {
      const files = [{ ...file('a.ts', []), text }];
      const outcomes = await runners.judge(ids.map((id) => ({ run: { root, rule: id, ruleFile: join(root, `.lawcheck/rules/${id}.mjs`), files, filesOf, ...(serve === undefined ? {} : { serve }) } })));
      return new Set(outcomes.map((outcome) => ('findings' in outcome ? outcome.findings[0]?.message : 'no finding')));
    };
    try {
      await work({ judgedBy, steps });
    } finally {
      mock.restoreAll();
      await runners.close();
    }
  });
}

export const noTree: Serve = async (what) => (what === 'uses' ? { uses: null, absent: 'no-reader' } : { language: null, tree: null, absent: 'no-reader' });
