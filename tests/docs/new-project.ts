import type { Claims } from '../contract/docs-blocks.ts';

const test = (name: string): string => `tests/acceptance/new-project.test.ts > ${name}`;

const SMALL_GAME = test('test 2750: the law of the small game is valid in a repository with no commit, where a breach is forbidden-use, the right file passes and a file of no type is untyped-file');
const EMPTY = test('test 2751: each command of the page for a project with no code runs in a repository with no code and no commit');

export const claims: Claims = {
  'block 1 under "2. Write a small law"': SMALL_GAME,
  'block 2 under "2. Write a small law"': EMPTY,
  'block 1 under "3. Prove it"': SMALL_GAME,
};
