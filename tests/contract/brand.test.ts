import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ROOT } from '../harness/sets.ts';
import { codeTheme } from '../../brand/code-theme.mjs';
import { css, posterCss } from '../../brand/css.mjs';
import { colorsIn, colorsOutside, contrast, pairProblems, pairsOf } from './brand-colors.ts';
import type { Tokens } from './brand-colors.ts';

const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const tokens = JSON.parse(read('brand/tokens.json')) as Tokens;
const values = new Set(Object.values(tokens.colors.dusk).map((value) => value.toLowerCase()));
const hexes = (text: string): string[] => (text.match(/#[0-9a-fA-F]{6}\b/g) ?? []).map((hex) => hex.toLowerCase());
const withText = (replaced: string): Tokens => ({ ...tokens, colors: { ...tokens.colors, dusk: { ...tokens.colors.dusk, text: replaced } } });

test('test 741: every contrast pair of brand/tokens.json reaches its minimum, and every color that carries text or a boundary stands in a pair', () => {
  const pairs = pairsOf(tokens);
  assert.ok(pairs.length >= 40, `${pairs.length} pairs`);
  assert.deepEqual(pairProblems(tokens), []);
  for (const pair of pairs) assert.ok(contrast(tokens.colors[pair.mode][pair.foreground]!, tokens.colors[pair.mode][pair.background]!) >= pair.minimum, `${pair.mode}: ${pair.foreground} on ${pair.background}`);
});

test('test 741: control, a text color that is too dark for its surface, a pair that names a missing color and a color in no pair are each caught', () => {
  assert.deepEqual(pairProblems(withText('#3A3A3A')).slice(0, 1), ['dusk: text on ground: 1.73, below 4.5']);
  assert.ok(pairProblems({ ...tokens, contrast: [...tokens.contrast, { mode: 'poster', foreground: 'code', on: ['paper'], minimum: 4.5 }] }).includes('poster: code on paper: a color the mode does not have'));
  assert.deepEqual(pairProblems({ ...tokens, colors: { ...tokens.colors, poster: { ...tokens.colors.poster, accent: '#123456' } } }), ['poster: accent is in no pair as the color on a surface']);
  assert.equal(contrast('#000000', '#FFFFFF'), 21);
});

test('test 741: the syntax colors name colors of the poster palette that reach 4.5 on its file surface, and the terminal colors name colors of dusk that reach 4.5 on its code surface', () => {
  const readable = (mode: string, surface: string): Set<string> => new Set(pairsOf(tokens).filter((pair) => pair.mode === mode && pair.background === surface && pair.minimum >= 4.5).map((pair) => pair.foreground));
  const [onFile, onCode] = [readable('poster', 'file'), readable('dusk', 'code')];
  for (const [name, role] of Object.entries(tokens.syntax)) assert.ok(onFile.has(role), `${name} is ${role}, which has no pair of 4.5 on file`);
  for (const [name, role] of Object.entries(tokens.terminal)) assert.ok(onCode.has(role), `${name} is ${role}, which has no pair of 4.5 on code`);
  assert.equal(tokens.terminal.red, 'fail');
  assert.equal(tokens.terminal.green, 'proof');
});

test('test 741: no file of site/ or film/ holds a color value, and a planted one of each shape is found (control)', () => {
  // The shared text of chrisdudek.com is copied word for word with its own colors; tests/contract/site-bars.test.ts holds these four files.
  const shared = ['site-bar.html', 'tool-bar.html', 'footer.html', 'bars.css'];
  assert.deepEqual(colorsOutside(ROOT, ['site', 'film']).filter((found) => !shared.some((file) => found.startsWith(`site/theme/bars/${file}`))), []);
  const root = mkdtempSync(join(tmpdir(), 'lawcheck-brand-'));
  try {
    const planted: Record<string, string> = {
      'site/a.css': 'a { color: #f8d794; }\nb { border: 1px solid red; }\nc { background: rgb(1 2 3); }\nd { outline: 1px solid color(display-p3 1 0 0); }',
      'site/b.vue': '<svg fill="white"></svg>\n<p style="color:#fff">x</p>',
      'film/c.mjs': "export const gold = '#F8D794';",
      'film/d.md': 'Text with <span style="color: tomato">a name</span> and issue #1234.',
    };
    const clean: Record<string, string> = {
      'site/e.css': 'a { color: var(--lc-text); border: 1px solid var(--lc-line-strong); fill: currentColor; background: transparent; border-radius: 8px; }',
      'site/f.md': 'See [the film](/#film) and issue #1234, &#123; and ![x](gold.png).',
      'site/node_modules/g.css': 'a { color: red; }',
      'film/pilot.json': '{"hash": "4ad480da8bdcbeff35b7e9d24893f42166d4edc973ca16b13a2157e34261059a"}',
    };
    for (const [path, text] of Object.entries({ ...planted, ...clean })) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    assert.deepEqual(colorsOutside(root, ['site', 'film']), [
      'site/a.css:1 #f8d794',
      'site/a.css:2 red',
      'site/a.css:3 rgb(',
      'site/a.css:4 color(display-p3',
      'site/b.vue:1 white',
      'site/b.vue:2 #fff',
      'film/c.mjs:1 #F8D794',
      'film/d.md:1 tomato',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  assert.deepEqual(colorsIn('x: #abc; y: &#123;'), [{ line: 1, value: '#abc' }]);
});

test('test 741: brand/ holds a color value only in tokens.json and in icon.svg, and the two colors of icon.svg are tokens of dusk', () => {
  const files = readdirSync(join(ROOT, 'brand')).sort();
  assert.deepEqual(files, ['code-theme.mjs', 'css.mjs', 'icon.svg', 'mark.svg', 'tokens.json']);
  for (const file of files.filter((name) => !['tokens.json', 'icon.svg'].includes(name))) assert.deepEqual(colorsIn(read(`brand/${file}`)), [], file);
  assert.deepEqual(hexes(read('brand/icon.svg')).sort(), [tokens.colors.dusk.brand, tokens.colors.dusk.ground].map((hex) => hex.toLowerCase()).sort());
  assert.ok(read('brand/mark.svg').includes('fill="currentColor"'));
});

test('test 741: the mark and the icon draw one tree, a single path, and the mark takes the color of the text around it', () => {
  const pathOf = (svg: string): string[] => [...svg.matchAll(/<path\b[^>]* d="([^"]+)"/g)].map((match) => match[1]!);
  const mark = pathOf(read('brand/mark.svg'));
  assert.equal(mark.length, 1);
  assert.deepEqual(pathOf(read('brand/icon.svg')), mark);
  assert.match(read('brand/mark.svg'), /viewBox="53 0 294 400"/);
});

test('test 741: css() writes every color of dusk and every font of the tokens into :root, and no value that is no token', () => {
  const root = css(tokens);
  assert.ok(root.startsWith(':root {') && root.indexOf('}') === root.length - 2, root);
  for (const [role, value] of Object.entries(tokens.colors.dusk)) assert.ok(root.includes(`--lc-${role.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}: ${value};`), role);
  for (const [role, font] of Object.entries(tokens.fonts)) assert.ok(root.includes(`--lc-font-${role}: "${font.family}", ${font.fallback};`), role);
  assert.ok(hexes(root).every((hex) => values.has(hex)));
});

test('test 741: every tint of the tokens is a color of dusk at a share between 1 and 99 percent, css() writes it as that color with its alpha, and css() writes no other color with an alpha', () => {
  const tints = (tokens as Tokens & { tints: Record<string, number[]> }).tints;
  const root = css(tokens);
  const written: string[] = [];
  for (const [role, percents] of Object.entries(tints)) {
    assert.ok(tokens.colors.dusk[role] !== undefined, `${role} is a color of dusk`);
    for (const percent of percents) {
      assert.ok(Number.isInteger(percent) && percent >= 1 && percent <= 99, `${role} ${percent}`);
      const value = `${tokens.colors.dusk[role]}${Math.round((percent * 255) / 100).toString(16).padStart(2, '0')}`;
      assert.ok(root.includes(`--lc-${role.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}-${percent}: ${value};`), `${role} ${percent}`);
      written.push(value.toLowerCase());
    }
  }
  assert.deepEqual((root.match(/#[0-9a-fA-F]{8}\b/g) ?? []).map((hex) => hex.toLowerCase()).sort(), written.sort());
});

test('test 741: posterCss() writes every color of the poster palette and each share of its posterTints into :root, and the style of the landing page asks for no color it does not write', () => {
  const { posterTints } = tokens as Tokens & { posterTints: Record<string, number[]> };
  const root = posterCss(tokens);
  const written = [...root.matchAll(/^  --([\w-]+): (#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?);$/gm)].map(([, name, value]) => [name, value]);
  const shares = Object.entries(posterTints).flatMap(([role, percents]) => percents.map((percent) => [`${role}-${percent}`, `${tokens.colors.poster[role]}${Math.round((percent * 255) / 100).toString(16).padStart(2, '0')}`]));
  assert.deepEqual(written, [...Object.entries(tokens.colors.poster), ...shares]);
  assert.equal(root.split('\n').length, written.length + 3);
  const sheet = read('site/landing/style.css');
  const own = new Set([...(read('site/theme/bars/bars.css') + sheet).matchAll(/--([\w-]+)\s*:/g)].map((match) => match[1]!));
  const asked = new Set([...sheet.matchAll(/var\(--([\w-]+)/g)].map((match) => match[1]!));
  const colors = new Set(written.map(([name]) => name));
  assert.deepEqual([...asked].filter((name) => !own.has(name) && !colors.has(name)), []);
  assert.deepEqual([...colors].filter((name) => !asked.has(name!)), []);
});

test('test 741: codeTheme() is one dark theme on the file surface of the poster palette, and every color in it is a color of that palette', () => {
  const theme = codeTheme(tokens);
  const { poster } = tokens.colors;
  assert.equal(theme.type, 'dark');
  assert.equal(theme.bg, poster.file);
  assert.equal(theme.fg, poster.white);
  const palette = new Set(Object.values(poster).map((value) => value.toLowerCase()));
  const used = hexes(JSON.stringify(theme));
  assert.ok(used.length > 0 && used.every((hex) => palette.has(hex)));
  const colorOf = (scope: string): string | undefined => theme.tokenColors.find((rule: { scope?: string[] }) => rule.scope?.includes(scope))?.settings.foreground;
  assert.equal(colorOf('keyword'), poster[tokens.syntax.keyword!]);
  assert.equal(colorOf('string'), poster[tokens.syntax.string!]);
  assert.equal(colorOf('comment'), poster[tokens.syntax.comment!]);
});
