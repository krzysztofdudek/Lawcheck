import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { StepRecord } from '../../dist/adapters/machine/step-record.js';
import { openDoors } from '../../dist/adapters/open-doors.js';
import { Lifetime } from '../../dist/adapters/processes/lifetime.js';
import type { RuleRun, RulesDoor } from '../../dist/core/doors/rules.js';
import { RUN_FINDINGS } from '../../dist/core/report/limits.js';
import { FindingBudget } from '../../dist/core/rule-answers/budget.js';
import type { RuleOutcome } from '../../dist/core/rule-answers/shapes.js';
import { simulatedRules } from '../simulator/rules.ts';

const lifetime = new Lifetime(process.env);
process.on('exit', () => lifetime.endAll());
const real: RulesDoor = openDoors({ env: process.env, record: new StepRecord(), lifetime, print: () => undefined }).doors.rules;
const SIDES: [string, RulesDoor][] = [['real', real], ['simulated', simulatedRules(real)]];

const file = (path: string) => ({ path, type: { id: 'source' }, text: 'a\nb\n', lines: ['a', 'b'] }) as never;
const FILES = ['a.ts', 'b.ts'];

interface Project {
  root: string;
  put(name: string, source: string): string;
  run(rule: string, source: string, more?: Partial<RuleRun>): RuleRun;
}

async function withProject<T>(work: (project: Project) => Promise<T>): Promise<T> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'lawcheck-door-rules-')));
  const put = (name: string, source: string) => {
    const path = join(root, '.lawcheck/rules', name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, source);
    return path;
  };
  const run = (rule: string, source: string, more: Partial<RuleRun> = {}): RuleRun => ({ root, rule, ruleFile: put(`${rule}.mjs`, source), files: FILES.map(file), filesOf: new Map([['source', FILES], ['none', []]]), ...more });
  try {
    return await work({ root, put, run });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

async function judged(door: RulesDoor, runs: RuleRun[]): Promise<RuleOutcome[]> {
  const runners = door.open();
  try {
    return await runners.judge(runs.map((run) => ({ run })));
  } finally {
    await runners.close();
  }
}

// Each side gets a project of its own, so neither reads what the other made. The root is taken out of what they say.
async function onBothSides(runs: (project: Project) => RuleRun[]): Promise<RuleOutcome[]> {
  const said: RuleOutcome[][] = [];
  for (const [, door] of SIDES) {
    await withProject(async (project) => {
      const outcomes = await judged(door, runs(project));
      said.push(outcomes.map((outcome) => ('crash' in outcome ? { crash: outcome.crash.replaceAll(project.root, '<root>') } : outcome)));
    });
  }
  assert.deepEqual(said[1], said[0], 'the simulated side answers as the real one');
  return said[0]!;
}

const source = (body: string) => `export function check({ files: [file], repo }) { ${body} }\n`;

test('test 1720: a rule gives the same findings on both sides of the rules door, with and without a line and in the order of the rules and the files', async () => {
  const outcomes = await onBothSides(({ run }) => [
    run('first', source("return [{ message: `two\\nlines of ${file.path}`, line: 2 }, { message: `whole ${file.type}`, more: 1 }];")),
    run('second', source("return [{ message: '{amount} of them', amount: 3, file: file.path, line: null }];")),
  ]);
  assert.deepEqual(outcomes[0], { findings: FILES.flatMap((path) => [{ rule: 'first', file: path, message: `two lines of ${path}`, line: 2 }, { rule: 'first', file: path, message: 'whole source' }]) });
  assert.deepEqual(outcomes[1], { findings: FILES.map((path) => ({ rule: 'second', file: path, message: '{amount} of them', amount: 3 })) });
});

test('test 1721: the rules of a run share one limit of findings on both sides of the rules door', async () => {
  const many = source(`return Array.from({ length: ${RUN_FINDINGS / 2 + 1} }, () => ({ message: 'x' }));`);
  const totals: unknown[] = [];
  for (const [, door] of SIDES) {
    await withProject(async ({ run }) => {
      const budget = new FindingBudget();
      const outcomes = await judged(door, ['one', 'two'].map((rule) => run(rule, many, { budget, files: [file('a.ts')] })));
      totals.push({ total: budget.total, byRule: [...budget.byRule], passed: budget.passed(), kept: outcomes.map((o) => ('findings' in o ? o.findings.length : o)) });
    });
  }
  assert.deepEqual(totals[1], totals[0]);
  assert.equal((totals[0] as { passed: boolean }).passed, true);
});

const WRONG: [string, string][] = [
  ['no list', "return 'x';"],
  ['a finding that is no object', 'return [null];'],
  ['a list as a finding', 'return [[]];'],
  ['no message', 'return [{}];'],
  ['a message that is no string', 'return [{ message: 2 }];'],
  ['another file', "return [{ message: 'x', file: 'other.ts' }];"],
  ['a file that is no path', "return [{ message: 'x', file: {} }];"],
  ['a line that is no integer', "return [{ message: 'x', line: '2' }];"],
  ['a line outside the file', "return [{ message: 'x', line: 7 }];"],
  ['an amount that is no number', "return [{ message: 'x', amount: 'x' }];"],
  ['an amount that is not finite', "return [{ message: 'x', amount: 1 / 0 }];"],
  ['a message past its limit', "return [{ message: 'x'.repeat(5000) }];"],
  ['a value the channel cannot carry', 'return () => 1;'],
  ['a message the channel cannot carry', 'return [{ message: Symbol() }];'],
  ['nothing', ''],
];

test('test 1722: a rule that throws, that does not load, that exports no check or returns a wrong value is named in the same words on both sides of the rules door', async () => {
  const broken: [string, string][] = [
    ['throws', source("throw new Error('boom\\nsecond line');")],
    ['throws-a-value', source('throw Object.create(null);')],
    ['rejects', 'export async function check() { await null; throw 7; }\n'],
    ['no-check', 'export const nothing = 1;\n'],
    ['no-module', 'export function check( {\n'],
    ['at-load', "throw new Error('at load');\n"],
    ...WRONG.map(([, body], at): [string, string] => [`wrong-${at}`, source(body)]),
  ];
  const outcomes = await onBothSides(({ run }) => broken.map(([rule, text]) => run(rule, text)));
  assert.deepEqual(outcomes.map((outcome) => 'crash' in outcome), broken.map(() => true), JSON.stringify(outcomes));
});

test('test 1723: a rule asks for the files of a type, the tree and the uses, and gets the same on both sides of the rules door', async () => {
  const serve = (async (what: string, asked: { path: string }) =>
    what === 'tree' ? (asked.path === 'a.ts' ? { tree: null, language: 'typescript', absent: 'too-large' } : { tree: null, language: null, absent: 'no-grammar' }) : { uses: [asked.path], skipped: null }) as never;
  const asks = "export async function check({ files: [file], repo }) { const [a, b, uses] = await Promise.all([file.tree(), file.tree(), file.uses()]); return [{ message: JSON.stringify([a, a === b, uses, await file.uses(), repo.filesOf('source'), repo.filesOf('none'), file.is('source'), file.is('none'), file.lines]) }]; }\n";
  const unknown = source("return repo.filesOf('nope');");
  const is = source("return file.is('nope') ? [] : [];");
  const reads = "import { readFileSync } from 'node:fs';\nexport function check() { return [{ message: readFileSync('.lawcheck/rules/reads.mjs', 'utf8').slice(0, 6) }]; }\n";
  const outcomes = await onBothSides(({ run }) => [run('asks', asks, { serve }), run('unknown', unknown), run('is', is), run('reads', reads, { files: [file('a.ts')] })]);
  assert.match(JSON.stringify(outcomes[0]), /too-large.*no-grammar/);
  assert.deepEqual(outcomes.slice(1), [{ crash: "throws on a.ts: unknown type 'nope'" }, { crash: "throws on a.ts: unknown type 'nope'" }, { findings: [{ rule: 'reads', file: 'a.ts', message: 'import' }] }]);
});

test('test 1724: the module of a companion gives its paths, or is named for a wrong answer, on both sides of the rules door', async () => {
  const companion = (body: string) => `export function companion({ file }) { ${body} }\n`;
  const outcomes = await onBothSides(({ run }) =>
    [companion("return [`docs/${file.path}.md`];"), companion("return 'x';"), companion('return [1];'), 'export function check() { return []; }\n'].map((text, at) => run(`c${at}`, text, { entry: 'companion' })),
  );
  assert.deepEqual(outcomes[0], { findings: [], paths: new Map(FILES.map((path) => [path, [`docs/${path}.md`]])) });
  assert.deepEqual(outcomes.slice(1).map((outcome) => 'crash' in outcome), [true, true, true]);
});

test('test 1725: a helper of a rule that is edited between two runs is loaded again on both sides of the rules door', async () => {
  for (const [side, door] of SIDES) {
    await withProject(async ({ put, run }) => {
      const rule = () => run('helped', "import { said } from './lib/said.mjs';\nexport function check() { return [{ message: said }]; }\n", { files: [file('a.ts')] });
      const messages: unknown[] = [];
      for (const said of ['before', 'after']) {
        put('lib/said.mjs', `export const said = '${said}';\n`);
        const [outcome] = await judged(door, [rule()]);
        messages.push(outcome !== undefined && 'findings' in outcome ? outcome.findings[0]?.message : outcome);
      }
      assert.deepEqual(messages, ['before', 'after'], side);
    });
  }
});
