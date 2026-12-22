import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { linesOf, MAX_FILES_A_LINE, movedFiles } from '../../dist/core/judgement/moved-files.js';
import type { FileText } from '../../dist/core/judgement/moved-files.js';
import { COMMIT, pure } from '../properties/support.ts';

const file = (path: string, ...lines: (string | number)[]): FileText => ({ path, text: lines.map((l) => (typeof l === 'number' ? `use(${l});` : l)).join('\n') });
const moved = (added: FileText[], deleted: FileText[]) => movedFiles(added.map(linesOf), deleted.map(linesOf));
const moves = (added: FileText[], deleted: FileText[]) => moved(added, deleted).map((move) => `${move.from} > ${move.to}`);

test('test 1788: an added file moved from a deleted one when half of the lines of the longer one are in both', () => {
  const old = file('a.ts', 1, 2, 3, 4, 5, 6);
  assert.deepEqual(moves([file('b.ts', 1, 2, 3, 7, 8, 9)], [old]), ['a.ts > b.ts']);
  assert.deepEqual(moves([file('b.ts', 1, 2, 3, 7, 8, 9, 10)], [old]), []);
  assert.deepEqual(moves([file('b.ts', 1, 1, 1, 7, 8, 9)], [old]), []);
  // The same name makes the deleted file a candidate whatever lines are rarest, so this asks the measure itself.
  assert.deepEqual(moves([file('y/a.ts', 1, 2, 3, 7, 8, 9, 10)], [old]), []);
  assert.deepEqual(moves([file('b.ts', 6, 5, 4, 3, 2, 1)], [old]), ['a.ts > b.ts']);
  assert.deepEqual(moves([file('b.ts', 1, 2, 3)], [file('a.ts', 1, 1, 1, 1, 1, 2, 3)]), [], 'equal lines count as often as they stand');
});

test('test 1789: empty files, braces, a licence header and fewer than three lines that say something move nothing', () => {
  const header = ['// Copyright someone', '/*', ' * Licensed', ' * to you', ' * under the terms', ' */', ''];
  assert.deepEqual(moves([file('b.ts', '')], [file('a.ts', '')]), []);
  assert.deepEqual(moves([file('b.ts', '}', '});', '', ']', 1)], [file('a.ts', '}', '});', '', ']', 2)]), []);
  assert.deepEqual(moves([file('b.ts', ...header, 1, 2, 3)], [file('a.ts', ...header, 4, 5, 6)]), []);
  assert.deepEqual(moves([file('b.ts', 1, 2, 9)], [file('a.ts', 1, 2, 8)]), []);
});

test('test 1789: a licence header is no shared text in any form of a comment', () => {
  const licence = ['Licensed under the terms', 'you may not use this file', 'except in compliance', 'without warranties', 'of any kind'];
  const each = (mark: string) => licence.map((line) => `${mark}${line}`);
  const headers = [
    ['/*', ...licence, '*/'],
    ['<?php', '/**', ...each(' * '), ' */'],
    ['<?xml version="1.0"?>', '<!--', ...licence, '-->'],
    ['#!/usr/bin/env python', '"""', ...licence, '"""'],
    ["'''" + licence[0], ...licence.slice(1), "'''"],
    ['(*', ...licence, '*)'],
    ['{-', ...licence, '-}'],
    ['<#', ...licence, '#>'],
    each('-- '), each('# '), each('## '), each(';; '), each('% '), each('// '),
    ['/* one line */', '', ...each('// ')],
  ];
  for (const header of headers) {
    assert.deepEqual(moves([file('b.x', ...header, 1, 2, 3)], [file('a.x', ...header, 4, 5, 6)]), [], header.join('\n'));
    assert.deepEqual(moves([file('b.x', ...header, 1, 2, 3, 7)], [file('a.x', 1, 2, 3)]), ['a.x > b.x'], header.join('\n'));
  }
});

test('test 1790: an exact copy moves when it keeps its name or holds three lines that say something', () => {
  assert.deepEqual(moves([file('y/index.ts', 1)], [file('x/index.ts', 1)]), ['x/index.ts > y/index.ts']);
  assert.deepEqual(moves([file('b.ts', 1)], [file('a.ts', 1)]), []);
  assert.deepEqual(moves([file('b.ts', 1, 2, 3)], [file('a.ts', 1, 2, 3)]), ['a.ts > b.ts']);
  assert.deepEqual(moves([{ path: 'b.ts', text: 'a\r\nb\r\nc\r\n' }], [file('a.ts', 'a', 'b', 'c')]), ['a.ts > b.ts']);
});

test('test 1791: a tie goes to the same folder and name, then the same name, then the first path, and each file moves once', () => {
  const lines = [1, 2, 3];
  const one = [file('new/b/x.ts', ...lines)];
  assert.deepEqual(moves(one, [file('a/a.ts', ...lines), file('old/x.ts', ...lines)]), ['old/x.ts > new/b/x.ts']);
  assert.deepEqual(moves(one, [file('a/x.ts', ...lines), file('old/b/x.ts', ...lines, 4)]), ['a/x.ts > new/b/x.ts']);
  assert.deepEqual(moves(one, [file('a/x.ts', ...lines), file('old/b/x.ts', ...lines)]), ['old/b/x.ts > new/b/x.ts']);
  assert.deepEqual(moves(one, [file('c.ts', ...lines), file('a.ts', ...lines)]), ['a.ts > new/b/x.ts']);
  assert.deepEqual(moves([file('q.ts', ...lines), file('p.ts', ...lines)], [file('a.ts', ...lines)]), ['a.ts > p.ts']);
  assert.deepEqual(moves(one, [file('a/a.ts', ...lines, 9), file('old/x.ts', ...lines, 9)]), ['old/x.ts > new/b/x.ts']);
  assert.deepEqual(moves([file('p.ts', 1, 2, 3, 4)], [file('a.ts', 1, 2, 3, 9), file('b.ts', 1, 2, 3, 4, 9)]), ['b.ts > p.ts']);
});

test('test 1792: files of one template and one name are found by the folder they stand in', () => {
  const shared = Array.from({ length: 8 }, (_, i) => i);
  const many = (root: string, own: number) =>
    Array.from({ length: MAX_FILES_A_LINE + 10 }, (_, i) => file(`${root}/m${String(i).padStart(3, '0')}/index.ts`, ...shared, own + i));
  const found = moved(many('new', 2000), many('old', 1000));
  assert.equal(found.length, MAX_FILES_A_LINE + 10);
  assert.ok(found.every((move) => move.from === move.to.replace('new/', 'old/')));
});

const text = fc.array(fc.integer({ min: 1, max: 6 }), { maxLength: 7 });
const side = (root: string) =>
  fc.uniqueArray(fc.record({ name: fc.constantFrom('a', 'b', 'c', 'd'), lines: text }), { maxLength: 4, selector: (one) => one.name })
    .map((all) => all.map((one) => file(`${root}/${one.name}.ts`, ...one.lines)));

test('test 1793: the order of the files does not change the answer, each moves once, and a move shares half of the longer file', () => {
  pure(
    COMMIT,
    fc.record({ added: side('new'), deleted: side('old') }),
    { classes: { 'something moved': (v) => moved(v.added, v.deleted).length > 0 } },
    ({ added, deleted }) => {
      const found = moved(added, deleted);
      assert.deepEqual(moved([...added].reverse(), [...deleted].reverse()), found);
      assert.equal(new Set(found.map((move) => move.from)).size, found.length);
      for (const move of found) {
        const lines = (path: string) => [...added, ...deleted].find((one) => one.path === path)!.text.split('\n');
        const left = lines(move.from);
        const shared = lines(move.to).filter((line) => left.includes(line) && left.splice(left.indexOf(line), 1)).length;
        assert.ok(shared * 2 >= Math.max(lines(move.from).length, lines(move.to).length));
      }
    },
  );
});
