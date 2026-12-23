import { test } from 'node:test';
import { onlyNewFindingsBlock } from './old-findings.ts';
import { COMMIT } from './support.ts';

test('test 2072: for any two texts of three files, moved or not, exactly the findings the change brings block, in the change and with --full, whether it is staged, committed or neither', () => onlyNewFindingsBlock(COMMIT));
