import assert from 'node:assert/strict';
import { test } from 'node:test';
import { page } from '../page/page.js';

test('the logo names Lawcheck', () => assert.match(page.brand(), /Lawcheck/));
test('the menu leads to the docs and to GitHub', () => assert.match(page.nav(), /docs\.lawcheck\.dev[\s\S]*github\.com/));
test('the page says that the check uses no AI', () => assert.match(page.check(), /No AI[\s\S]*no network/));
test('the page says how many languages one law reads', () => assert.match(page.languages(), /\d+ languages/));
test('the page names the license', () => assert.match(page.license(), /MIT license/i));
test('the page says where Lawcheck runs', () => assert.match(page.machine(), /Runs on your machine/));
test('the install command is there to copy', () => assert.match(page.install(), /npm install --global lawcheck[\s\S]*data-copy/));
test('the byline leads to the author', () => assert.match(page.byline(), /href="https:\/\/chrisdudek\.com"[\s\S]*Krzysztof Dudek/));
test('the footer leads to the changelog and to npm', () => assert.match(page.footer(), /changelog[\s\S]*npmjs\.com/));
