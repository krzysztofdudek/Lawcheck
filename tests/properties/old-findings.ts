import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import fc from 'fast-check';
import { check, git } from '../acceptance/helpers.ts';
import { lawOf, onBranch, put, rulePath, typeOf } from '../acceptance/old-findings-shared.ts';
import { tool } from './support.ts';
import type { Speed } from './support.ts';

// Finds every foo, and once a file how many bars it holds, which may only fall.
const RULE = `export function check({ files: [file] }) {
  const bars = file.lines.filter((text) => text === 'bar').length;
  const foos = file.lines.flatMap((text, at) => (text === 'foo' ? [{ line: at + 1, message: 'is foo' }] : []));
  return bars === 0 ? foos : [...foos, { amount: bars, message: 'holds {amount} bars' }];
}
`;
const FILES = { '.lawcheck/law.yaml': lawOf({ words: '' }, typeOf('code', 'src/**', ['words'])), [rulePath('words')]: RULE };
const NAMES = ['a', 'b', 'c'];

interface Case {
  before: string[][];
  now: string[][];
  // Whether the file changes its name too. Each file holds six lines of its own, so a moved file is told by them.
  moves: boolean[];
  // How far git has the change: on disk, staged or committed. test 2044 asks all three of one change.
  state: 0 | 1 | 2;
}

interface Found {
  file: string;
  message: string;
  debt: boolean;
}

const text = fc.array(fc.constantFrom('foo', 'bar', 'x'), { maxLength: 5 });
const each = <T>(of: fc.Arbitrary<T>) => fc.array(of, { minLength: NAMES.length, maxLength: NAMES.length });
const cases: fc.Arbitrary<Case> = fc.record({ before: each(text), now: each(text), moves: each(fc.boolean()), state: fc.constantFrom(0, 1, 2) });

const count = (of: string[], word: string) => of.filter((one) => one === word).length;
const textOf = (name: string, words: string[]) => [...Array.from({ length: 12 }, (_, at) => `own ${name} ${at}`), ...words, ''].join('\n');
const pathOf = (name: string, moved: boolean) => (moved ? `src/moved/${name}2.ts` : `src/${name}.ts`);

function expected({ before, now }: Case): string[] {
  return now.flatMap((words, i) => {
    const more = count(words, 'foo') - count(before[i]!, 'foo');
    const foos = Array.from({ length: Math.max(0, more) }, () => `${i} is foo`);
    return count(words, 'bar') > count(before[i]!, 'bar') ? [...foos, `${i} holds bars`] : foos;
  });
}

async function holds(one: Case, args: string[]): Promise<void> {
  const before = Object.fromEntries(NAMES.map((name, i) => [pathOf(name, false), textOf(name, one.before[i]!)]));
  await onBranch({ ...FILES, ...before }, async (repo) => {
    for (const path of Object.keys(before)) rmSync(join(repo, path));
    const paths = NAMES.map((name, i) => pathOf(name, one.moves[i]!));
    put(repo, Object.fromEntries(NAMES.map((name, i) => [paths[i]!, textOf(name, one.now[i]!)])));
    if (one.state > 0) git(repo, 'add', '-A');
    if (one.state > 1) git(repo, 'commit', '-q', '--allow-empty', '-m', 'change');
    const { findings }: { findings: Found[] } = JSON.parse((await check(repo, ...args, '--base', 'main', '--json')).stdout);
    const blocking = findings.filter(({ debt }) => !debt);
    assert.deepEqual(blocking.map(({ file, message }) => `${paths.indexOf(file)} ${message.replace(/\d+ /, '')}`).sort(), expected(one).sort());
  });
}

// The change and --full are held to the same truth, each in a test of its own.
export function onlyNewFindingsBlock(speed: Speed, ...args: string[]): Promise<void> {
  const classes = {
    'a finding that is new': (one: Case) => expected(one).length > 0,
    'old findings alone': (one: Case) => expected(one).length === 0 && one.now.some((words) => count(words, 'foo') > 0),
    'a moved file': (one: Case) => one.moves.includes(true),
    staged: (one: Case) => one.state === 1,
    committed: (one: Case) => one.state === 2,
  };
  return tool(speed, cases, { classes }, (one) => holds(one, args));
}
