import { createParserHost } from '@chrisdudek/runes/ast';
import type { ParsedFile } from '@chrisdudek/runes/relations';
import * as TreeSitter from 'web-tree-sitter';
import { FlatTreeWriter } from '../protocol/flat-tree.js';
import type { FlatTree } from '../protocol/flat-tree.js';

type Tree = ParsedFile['tree'];

type Cursor = ReturnType<Tree['walk']>;

export function parserHost(grammarDir: string, runtimeIdentity: () => string) {
  return createParserHost({ runtime: TreeSitter, runtimeIdentity, grammarDirs: [grammarDir] });
}

function goToNext(cursor: Cursor, parents: number[]): boolean {
  while (!cursor.gotoNextSibling()) {
    if (!cursor.gotoParent()) return false;
    parents.pop();
  }
  return true;
}

export function flatten(tree: Tree): FlatTree {
  const flat = new FlatTreeWriter();
  const parents: number[] = [];
  const cursor = tree.walk();
  try {
    for (let more = true; more; ) {
      const { row, column } = cursor.startPosition;
      const self = flat.add({
        parent: parents.at(-1) ?? null,
        type: cursor.nodeType,
        field: cursor.currentFieldName,
        named: cursor.nodeIsNamed,
        start: cursor.startIndex,
        end: cursor.endIndex,
        line: row + 1,
        column,
      });
      if (cursor.gotoFirstChild()) parents.push(self);
      else more = goToNext(cursor, parents);
    }
    return flat.tree();
  } finally {
    cursor.delete();
  }
}
