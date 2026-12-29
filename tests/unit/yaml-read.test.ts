import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as YAML from 'yaml';
import { readWith } from '../../dist/runner/yaml-read.js';
import type { Yaml } from '../../dist/runner/yaml-read.js';

const library = YAML as unknown as Yaml;
const read = (text: string) => readWith(library, text);

test('test 2538: a key that a mapping holds twice is an error at its line, in a nested mapping too, and only keys that the library holds equal count as one', () => {
  const twice = { message: 'Map keys must be unique' };
  assert.deepEqual(read('a: 1\nb: 2\na: 3\n'), { data: null, error: { ...twice, line: 3 } });
  assert.deepEqual(read('- k: {x: 1,\n      x: 2}\n'), { data: null, error: { ...twice, line: 2 } });
  assert.deepEqual(read('? {a: 1, a: 2}\n: b\n'), { data: null, error: { ...twice, line: 1 } });
  assert.equal(read('a: 1\na: 2\nb: [\n').error?.line, 2);
  assert.equal(read('b: ]\na: 1\na: 2\n').error?.line, 1);
  for (const text of ['1: a\n"1": b\n', '.nan: a\n.nan: b\n', '? [a]\n: 1\n? [a]\n: 2\n', 'a: {k: 1}\nb: {k: 2}\n']) assert.equal(read(text).error, null, text);
});

test('test 2539: the keys of a large mapping are each looked at a few times and never compared pair by pair', () => {
  let looked = 0;
  const counting: Yaml = {
    ...library,
    visit: library.visit,
    isScalar: library.isScalar,
    LineCounter: library.LineCounter,
    parseDocument: (text, options) => {
      const uniqueKeys = (options as { uniqueKeys?: unknown }).uniqueKeys === false ? false : () => (looked++, false);
      const document = library.parseDocument(text, { ...options, uniqueKeys });
      for (const { key } of (document as unknown as { contents: { items: { key: { value: unknown } }[] } }).contents.items) {
        const { value } = key;
        Object.defineProperty(key, 'value', { get: () => (looked++, value) });
      }
      return document;
    },
  };
  const keys = 2000;
  const answer = readWith(counting, Array.from({ length: keys }, (_, i) => `k${i}: 1\n`).join(''));
  assert.equal(answer.error, null);
  assert.ok(looked <= 3 * keys, `${looked} looks at ${keys} keys`);
});
