// The moves of a visitor: a finger, a wheel, a trackpad and the keys. Each function makes one move, down the story or back up.

const wait = (page, ms) => page.waitForTimeout(ms);

// A finger on the glass. Only Chromium lets a test send one, and there it is a real touch: the browser scrolls and snaps by itself.
async function finger(page, size) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x: size.width / 2, y }] });
  return (share, ms) => async (up) => {
    const { height } = page.viewportSize();
    const far = height * share * (up ? -1 : 1);
    const from = height * (up ? 0.06 : 0.84);
    const count = Math.max(3, Math.round(ms / 12));
    await touch('touchStart', from);
    for (let i = 1; i <= count; i += 1) {
      await wait(page, 10);
      await touch('touchMove', from - (far * i) / count);
    }
    await touch('touchEnd');
  };
}

// WebKit has no such door, so here the scroll comes from a script. The browser snaps it by the same rules, one mark at a time.
const scripted = (page) => (px) => (up) =>
  page.evaluate((top) => {
    const story = document.querySelector('.story');
    const inside = getComputedStyle(story).overflowY === 'auto';
    (inside ? story : window).scrollBy({ top, behavior: 'smooth' });
  }, up ? -px : px);

const turns = (page, sizes, gap) => async (up) => {
  await page.mouse.move(200, 300);
  for (const size of sizes) {
    await page.mouse.wheel(0, up ? -size : size);
    await wait(page, gap);
  }
};

// What a trackpad sends for one push: the fingers speed up, leave it, and the turns run out slowly.
const PUSH = [
  3, 9, 22, 48, 76, 90, 84, 77, 70, 64, 58, 53, 48, 44, 40, 36, 33, 30, 27, 24, 22, 20, 18, 16, 14, 13, 11,
  10, 9, 8, 7, 6, 5, 4, 4, 3, 3, 2, 2, 2, 1, 1, 1, 1,
];

export async function gestures(page, kind, size) {
  const wheel = { 'one turn of a wheel': turns(page, [100], 0), 'a quick spin of a wheel': turns(page, [100, 100, 100, 100], 25), 'a push on a trackpad': turns(page, PUSH, 12) };
  const keys = {
    'an arrow key': (up) => page.keyboard.press(up ? 'ArrowUp' : 'ArrowDown'),
    'the space bar': (up) => page.keyboard.press(up ? 'Shift+Space' : 'Space'),
    'page down': (up) => page.keyboard.press(up ? 'PageUp' : 'PageDown'),
  };
  const mouse = { ...wheel, ...keys };
  if (size.width >= 1200) return mouse;
  if (kind === 'chromium') {
    const swipe = await finger(page, size);
    const touch = { 'a normal swipe': swipe(0.3, 160), 'a gentle swipe': swipe(0.2, 500), 'a short flick': swipe(0.1, 60), 'a long, quick flick': swipe(0.78, 80) };
    return size.width < 600 ? touch : { ...touch, 'an arrow key': keys['an arrow key'] };
  }
  const scroll = scripted(page);
  const touch = { 'a normal scroll': scroll(size.height * 0.3), 'a short scroll': scroll(60), 'a long, quick scroll': scroll(size.height * 3) };
  return size.width < 600 ? touch : { ...touch, 'an arrow key': keys['an arrow key'] };
}
