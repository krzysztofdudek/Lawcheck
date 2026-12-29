import type { Claims } from '../contract/docs-blocks.ts';

const test = (name: string): string => `tests/acceptance/guard.test.ts > ${name}`;

export const claims: Claims = {
  'block 1 under "Run the check by itself"': 'tests/contract/docs-names.test.ts > test 434: every command of a docs page or of the README exists, and every flag given to it is one the command takes',
  'block 1 under "What guards the law now"': test('test 2723: guard alone says which of the three run the check, in text and in JSON, and writes nothing'),
  'block 2 under "What guards the law now"': test('test 2723: guard alone says which of the three run the check, in text and in JSON, and writes nothing'),
  'block 1 under "Before each commit or push"': test('test 2710: a fresh repository gets .githooks/pre-commit and core.hooksPath, the printed next line adds the hook as executable, and the printed undo takes every one of them away'),
  'block 2 under "Before each commit or push"': test('test 2710: a fresh repository gets .githooks/pre-commit and core.hooksPath, the printed next line adds the hook as executable, and the printed undo takes every one of them away'),
  'block 1 under "A job in CI"': test('test 2730: the workflow for both laws is the text of docs/ci.md, and the workflows for one law are that text with the lines the page gives'),
};
