// Runs inside the page: layout.mjs sends this file to the browser as text, so it imports nothing.
const BOXES = '.thing, .paper, .copy, .field, .what, .open, .bar, h1';
const PRESSED = 'button, summary, label, .bar a, .links a, .tasks a, .copy button';

const shows = (element) => element.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true });
const nameOf = (text) => `"${text.replace(/\s+/g, ' ').trim().slice(0, 60)}"`;

// Every run of letters with the boxes of its lines. Archivo and Inter leave about a fifth of the line above and below the letters.
// Spaces at either end stay out, because a browser hangs them past the end of a line of code and nobody sees them.
function runs() {
  const found = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node !== null; node = walk.nextNode()) {
    const parent = node.parentElement;
    if (node.data.trim() === '' || !shows(parent) || parent.closest('.skip, script') !== null) continue;
    const range = document.createRange();
    range.setStart(node, node.data.search(/\S/));
    range.setEnd(node, node.data.trimEnd().length);
    const size = Number.parseFloat(getComputedStyle(parent).fontSize);
    const lines = [...range.getClientRects()].filter(({ width, height }) => width > 1 && height > 1).map((box) => {
      const middle = (box.top + box.bottom) / 2 + scrollY;
      return { left: box.left, right: box.right, top: middle - size * 0.36, bottom: middle + size * 0.36 };
    });
    found.push({ text: node.data, parent, size, lines });
  }
  return found;
}

const boxOf = (element) => {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return { left, right, top: top + scrollY, bottom: bottom + scrollY };
};
const shared = (a, b, from, to) => Math.min(a[to], b[to]) - Math.max(a[from], b[from]);
const meet = (a, b) => shared(a, b, 'left', 'right') > 1.5 && shared(a, b, 'top', 'bottom') > 1.5;
const leaves = (a, b, slack) => ['left', 'top'].some((edge) => a[edge] < b[edge] - slack) || ['right', 'bottom'].some((edge) => a[edge] > b[edge] + slack);

function overlaps(all) {
  const lines = all.flatMap((run) => run.lines.map((box) => ({ box, run }))).sort((a, b) => a.box.top - b.box.top);
  const faults = [];
  lines.forEach((one, at) => {
    for (let next = at + 1; next < lines.length && lines[next].box.top < one.box.bottom; next++) {
      if (meet(one.box, lines[next].box)) faults.push({ kind: 'overlap', what: `${nameOf(one.run.text)} and ${nameOf(lines[next].run.text)}` });
    }
  });
  return faults;
}

function outside(all) {
  const faults = [];
  for (const { text, parent, lines } of all) {
    const holder = parent.closest(BOXES);
    if (holder !== null && lines.some((line) => leaves(line, boxOf(holder), 2))) faults.push({ kind: 'leaves its field', what: nameOf(text) });
    for (let box = parent; box !== null && box !== document.body; box = box.parentElement) {
      if (getComputedStyle(box).overflowX === 'visible') continue;
      if (lines.some((line) => leaves(line, boxOf(box), 1))) faults.push({ kind: 'cut', what: nameOf(text) });
    }
  }
  return faults;
}

// Where each word of a text ends on the page.
function endsOf(node) {
  return [...node.data.matchAll(/[^\s\u00a0]+/g)].flatMap((word) => {
    const range = document.createRange();
    range.setStart(node, word.index);
    range.setEnd(node, word.index + word[0].length);
    const last = [...range.getClientRects()].at(-1);
    return last === undefined ? [] : [last.bottom];
  });
}

function lastLines() {
  const faults = [];
  for (const block of document.querySelectorAll('h1, h2, h3, p, dt, dd, summary, .tasks a')) {
    if (!shows(block) || block.closest('.text, .line, .links, .tabs') !== null) continue;
    const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const ends = [];
    for (let node = walk.nextNode(); node !== null; node = walk.nextNode()) ends.push(...endsOf(node));
    const line = ends.at(-1) - Number.parseFloat(getComputedStyle(block).fontSize) * 0.7;
    const below = ends.filter((bottom) => bottom >= line).length;
    if (ends.length > 2 && below === 1) faults.push({ kind: 'lone word', what: nameOf(block.textContent) });
  }
  return faults;
}

function pressed() {
  return [...document.querySelectorAll(PRESSED)].filter(shows).flatMap((element) => {
    const { width, height } = element.getBoundingClientRect();
    if (Math.min(width, height) >= 43.9) return [];
    return [{ kind: 'button', what: `${nameOf(element.textContent)} is ${Math.round(width)} x ${Math.round(height)} px` }];
  });
}

const covers = (full, cell) => full.left < cell.right && full.right > cell.left && full.top < cell.bottom && full.bottom > cell.top;

// The largest empty rectangle of a field, on a grid of 40 by 40 cells, as a share of the field.
function emptiest(field, filled) {
  const box = boxOf(field);
  const [wide, high] = [(box.right - box.left) / 40, (box.bottom - box.top) / 40];
  const heights = Array(40).fill(0);
  let most = 0;
  for (let row = 0; row < 40; row++) {
    for (let column = 0; column < 40; column++) {
      const [left, top] = [box.left + column * wide, box.top + row * high];
      const cell = { left, right: left + wide, top, bottom: top + high };
      heights[column] = filled.some((full) => covers(full, cell)) ? 0 : heights[column] + 1;
    }
    for (let from = 0; from < 40; from++) {
      let low = Infinity;
      for (let to = from; to < 40; to++) {
        low = Math.min(low, heights[to]);
        most = Math.max(most, low * (to - from + 1));
      }
    }
  }
  return most / 1600;
}

function empties(all) {
  const things = [...document.querySelectorAll('.thing, .paper, .copy, .count, .tabs, img')].filter(shows).map(boxOf);
  const filled = [...things, ...all.flatMap(({ lines }) => lines)];
  return [...document.querySelectorAll('.field')].filter(shows).flatMap((field) => {
    const share = emptiest(field, filled);
    return share > 0.4 ? [{ kind: 'empty', what: `${nameOf(field.querySelector('h1, h2, h3').textContent)} is ${Math.round(share * 100)} % empty in one piece` }] : [];
  });
}

// eslint-disable-next-line no-unused-vars -- layout.mjs calls it by its name.
function look() {
  const all = runs();
  const faults = [...overlaps(all), ...outside(all), ...lastLines(), ...pressed(), ...empties(all)];
  for (const { text, size } of all) if (size < 13.9) faults.push({ kind: 'small', what: `${nameOf(text)} has ${size} px` });
  const page = document.scrollingElement;
  if (page.scrollWidth > innerWidth + 1) faults.push({ kind: 'sideways', what: `the page is ${page.scrollWidth} px wide` });
  // A phone, upright or on its side, may show the line about Lawcheck and the install command below the first screen.
  const first = document.querySelector(Math.min(innerWidth, innerHeight) < 560 ? '.story' : '.first');
  if (first !== null && boxOf(first).bottom > innerHeight + 1) faults.push({ kind: 'first screen', what: `it ends at ${Math.round(boxOf(first).bottom)} px` });
  return faults;
}
