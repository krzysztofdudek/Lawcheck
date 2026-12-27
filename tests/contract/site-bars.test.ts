import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { site } from '../../site/landing/build.mjs';
import { BARS_CSS, barsProblems, footer, siteBar, SOURCES, toolBar, VERSION } from '../../site/theme/bars.mjs';

// One row for each version of the shared text. A change of that text takes a new version and a new row.
const VERSIONS: Record<string, string> = { '1.1': '4c6f14359bddbb9d', '1.2': 'f20a82aa0485bdc3' };

const PAGE = `<head><meta name="theme-color" content="#171a21"><style>${BARS_CSS}</style></head><body>${siteBar()}${toolBar('docs', 'true')}<main id="main"></main>${footer(2031)}</body>`;

test('test 2513: the bars and the footer of chrisdudek.com are the text of the version site/theme/bars.mjs names, so none of them changes while the version stays', () => {
  assert.equal(createHash('sha256').update(JSON.stringify(SOURCES)).digest('hex').slice(0, 16), VERSIONS[VERSION]);
});

test('test 2514: the built landing page and its 404 page carry the site bar, the tool bar, the footer and their styles, and the check names each part a page lacks (control)', () => {
  const { texts } = site();
  for (const [name, current] of [['index.html', 'page'], ['404.html', 'true']] as const) assert.deepEqual(barsProblems(texts[name]!, name, toolBar('tool', current)), []);

  const faults = (from: string, to: string): string[] => barsProblems(PAGE.replace(from, () => to), 'a.html', toolBar('docs', 'true'));
  assert.deepEqual(faults('', ''), []);
  assert.deepEqual(faults('Work with me', 'Hire me'), ['a.html does not carry the site bar of version 1.2']);
  assert.deepEqual(faults(toolBar('docs', 'true'), toolBar('docs', 'page')), ['a.html does not carry the tool bar of version 1.2 with its mark']);
  assert.deepEqual(faults('class="cd-owner"', 'class="owner"'), ['a.html does not carry the footer of version 1.2']);
  assert.deepEqual(faults('.cd-site {', '.site {'), ['a.html does not carry the styles of version 1.2']);
  assert.deepEqual(faults('</body>', '<footer></footer></body>'), ['a.html has not exactly one footer']);
  assert.deepEqual(faults('<main id="main">', '<main>'), ['a.html has not one skip link and one #main']);
  assert.deepEqual(faults('content="#171a21"', 'content="#ffffff"'), ['a.html does not give the browser the color #171a21']);
});
