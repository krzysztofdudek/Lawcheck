import { test } from 'node:test';
import { onlyNewFindingsBlock } from './old-findings.ts';
import { COMMIT } from './support.ts';

test('test 2072: for any two texts of three files, moved or not, exactly the findings the change brings block, whether it is staged, committed or neither', () => onlyNewFindingsBlock(COMMIT));

test('test 2081: a check of every file calls the same findings of the changed files new, for any two texts of them, moved or not', () => onlyNewFindingsBlock(COMMIT, '--full'));
