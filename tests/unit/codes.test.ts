import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryOf } from '../../dist/core/report/codes.js';
import type { ErrorItem } from '../../dist/core/report/shapes.js';
import { progressBuffer } from '../../dist/adapters/machine/step-record.js';
import { beatOf, writeStep } from '../../dist/protocol/progress-layout.js';
import type { RunEnding } from '../../dist/run-ending.js';
import { watchSteps } from '../../dist/watches.js';
import { STEP_MS } from '../../dist/core/report/limits.js';
import { every } from '../harness/time.ts';

test('test 1767: a prompt that is too large is split, or the limit is raised to at least the characters it holds', () => {
  const message = 'the prompt for clear-errors holds 1457 characters; reviewer.max_chars is 1000';
  assert.equal(
    entryOf('too-large-to-review').next({ file: 'src/cli/main.ts', message, command: 'check' }),
    'split src/cli/main.ts, or ask the user to raise reviewer.max_chars in .lawcheck/config.yaml to 1457 or more',
  );
});

// The message is the one the watch of the steps writes, so that a change of it cannot leave the next step behind.
async function messageOfSlowStep(what: string): Promise<string> {
  const shared = progressBuffer();
  writeStep(shared, what, '');
  beatOf(shared)[0] = Date.now() - STEP_MS - 1;
  return new Promise((done) => {
    const stop = every(100, () => {}, { hold: true });
    const ending = { writing: false, fail: (item: ErrorItem) => (stop(), done(item.message)) };
    watchSteps(shared, ending as unknown as RunEnding);
  });
}

test('test 1768: a step past its limit is answered by what the step was', async () => {
  const cases = [
    ['typing slow/a.ts', 'simplify the content pattern that backtracks on slow/a.ts, then run lawcheck explain again'],
    ['running git ls-files -z', 'run git ls-files -z by hand to see what it waits for, then run lawcheck explain again'],
    ['judging the findings', 'run lawcheck explain again with fewer programs beside it, and report it if it stays'],
  ];
  const nexts = await Promise.all(cases.map(async ([what]) => entryOf('step-too-slow').next({ file: null, message: await messageOfSlowStep(what!), command: 'explain' })));
  assert.deepEqual(nexts, cases.map(([, next]) => next));
});
