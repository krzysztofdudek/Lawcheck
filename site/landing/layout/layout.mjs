// Opens the built landing page on every screen of screens.mjs: README.md, "Look at every screen".
import { join, resolve } from 'node:path';
import { lookAtScreens } from '../../theme/layout/screens.mjs';

const SHAPE = {
  unseen: '.skip, script',
  boxes: '.thing, .paper, .copy, .field, .what, .open, .bar, h1',
  pressed: [['button, summary, label, .bar a, .links a, .tasks a, .copy button', 44]],
  blocks: 'h1, h2, h3, p, dt, dd, summary, .tasks a',
  fields: '.field',
  things: '.thing, .paper, .copy, .count, .tabs, img',
  // A phone, upright or on its side, may show the line about Lawcheck and the install command below the first screen.
  first: ['.story', '.first'],
};

async function* open(page) {
  yield;
  await page.evaluate(() => document.querySelectorAll('details').forEach((one) => { one.open = true; }));
  for (const tab of await page.locator('.tabs label').all()) {
    await tab.click();
    yield;
  }
}

const root = resolve(process.env.PAGE ?? join(import.meta.dirname, '..', '.vitepress', 'dist'));
await lookAtScreens(root, ['/', '/404.html'].map((path) => ({ path, shape: SHAPE, open })));
