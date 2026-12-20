import { readFileSync, statSync } from 'node:fs';
import { posix } from 'node:path';
import { importsOf, isOutside } from './lib/code.mjs';

const texts = new Map();

function isFile(path) {
  return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
}

function valueImports(path, text) {
  const out = [];
  for (const found of importsOf(text)) {
    if (found.typeOnly || isOutside(found.module)) continue;
    const joined = posix.join(posix.dirname(path), found.module);
    const target = [joined, joined.replace(/\.js$/, '.ts'), joined.replace(/\.mjs$/, '.mts')].find(isFile);
    if (target !== undefined) out.push({ line: found.line, target });
  }
  return out;
}

function importsFrom(path) {
  if (!texts.has(path)) texts.set(path, valueImports(path, readFileSync(path, 'utf8')));
  return texts.get(path);
}

function wayBack(first, home) {
  const seen = new Set([first]);
  const queue = [[first]];
  for (const trail of queue) {
    for (const { target } of importsFrom(trail.at(-1))) {
      if (target === home) return trail;
      if (!seen.has(target)) queue.push([...trail, target]);
      seen.add(target);
    }
  }
  return null;
}

export function check({ files: [file] }) {
  return valueImports(file.path, file.text).flatMap(({ line, target }) => {
    const back = wayBack(target, file.path);
    if (back === null) return [];
    return [{ line, message: `imports ${back.join(', which imports ')}, which imports this file back; move what both need into a module that imports neither` }];
  });
}
