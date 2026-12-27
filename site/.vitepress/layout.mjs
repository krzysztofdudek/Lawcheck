// Opens the built documentation on every screen of screens.mjs, one page of each kind: ../landing/README.md, "Look at every screen".
import { join, resolve } from 'node:path';
import { DOCS_PATH } from '../theme/address.mjs';
import { lookAtScreens } from '../theme/layout/screens.mjs';

const SHAPE = {
  unseen: '.cd-skip, .cd-hidden, script',
  boxes: ".tasks a, .pager a, .related, div[class*='language-'], .custom-block, .opening, .foot, .VPNavBar, .VPLocalNav, .VPSidebar, .aside, .content-container, .cd-row, .cd-foot",
  pressed: [
    // The links of the shared footer are as narrow as their words on a wide screen, as chrisdudek.com draws them.
    ['.cd-foot a', 24],
    ['button.copy, .VPLocalNav button, .tasks a, .pager a, .related a, .foot .links a, .cd-row a, .lost > main a', 44],
    ['button, .trail a, .VPSidebarItem .link, .outline-link, .VPNavBarMenuLink', 24],
  ],
  blocks: '.opening h1, .lost h1, .vp-doc h2, .vp-doc h3, .tasks a',
};
const PAGES = ['/', '/quick-start.html', '/codes.html', '/commands.html', '/languages.html', '/claude-code.html', '/changelog.html', '/404.html'];

async function* still() {
  yield;
}

const running = (page) => page.waitForFunction(() => document.querySelector('#app').__vue_app__ !== undefined);

// A wide screen shows the menu and the list of the page's headings at all times, and then there is nothing to open.
const behind = (button) => async function* (page) {
  await running(page);
  const opens = page.locator(button);
  if (!(await opens.isVisible())) return;
  await opens.click();
  await page.waitForTimeout(400);
  yield;
};

async function* search(page) {
  await running(page);
  await page.locator('.DocSearch-Button').click();
  await page.locator('.VPLocalSearchBox .search-input').waitFor();
  yield;
  await page.locator('.VPLocalSearchBox .search-input').fill('script rule');
  await page.locator('.VPLocalSearchBox .result').first().waitFor();
  yield;
}

const root = resolve(process.env.PAGE ?? join(import.meta.dirname, 'dist'));
const views = [
  ...PAGES.map((path) => ({ path, shape: SHAPE, open: still })),
  { name: 'menu', path: '/quick-start.html', shape: { ...SHAPE, within: '.VPSidebar' }, open: behind('.VPLocalNav .menu') },
  { name: 'headings', path: '/codes.html', shape: { ...SHAPE, within: '.VPLocalNavOutlineDropdown .items', boxes: '.items' }, open: behind('.VPLocalNavOutlineDropdown > button') },
  { name: 'search', path: '/quick-start.html', shape: { ...SHAPE, within: '.VPLocalSearchBox' }, open: search },
];
await lookAtScreens(root, views.map((view) => ({ name: view.path, ...view, path: `${DOCS_PATH}${view.path}` })));
