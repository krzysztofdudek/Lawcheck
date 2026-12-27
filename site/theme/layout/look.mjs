// Runs inside the page: screens.mjs sends this file to the browser as text, so it imports nothing. The shape is what the site says its pages are made of.
const shows = (element) => element.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true, opacityProperty: true });
// A box of one pixel holds words for a screen reader alone.
function isTucked(element) {
  for (let box = element; box !== null; box = box.parentElement) {
    const { overflowX, position } = getComputedStyle(box);
    if (position === 'absolute' && overflowX === 'hidden' && box.clientWidth <= 1) return true;
  }
  return false;
}
const nameOf = (text) => `"${text.replace(/\s+/g, ' ').trim().slice(0, 60)}"`;

const boxOf = (element) => {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return { left, right, top: top + scrollY, bottom: bottom + scrollY };
};
const scrolls = (element) => element.scrollHeight > element.clientHeight && /auto|scroll/.test(getComputedStyle(element).overflowY);

// The part of a long box that is scrolled out of sight lies under what stands beside the box, and nobody sees it there.
function windowOf(element) {
  for (let box = element; box !== null && box !== document.body; box = box.parentElement) if (scrolls(box)) return boxOf(box);
  return { top: -Infinity, bottom: Infinity };
}

// Every run of letters with the boxes of its lines. Archivo and Inter leave about a fifth of the line above and below the letters.
// Spaces at either end stay out, because a browser hangs them past the end of a line of code and nobody sees them.
function runs(within, unseen) {
  const found = [];
  const walk = document.createTreeWalker(within, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node !== null; node = walk.nextNode()) {
    const parent = node.parentElement;
    if (node.data.trim() === '' || !shows(parent) || parent.closest(unseen) !== null || isTucked(parent)) continue;
    const range = document.createRange();
    range.setStart(node, node.data.search(/\S/));
    range.setEnd(node, node.data.trimEnd().length);
    const size = Number.parseFloat(getComputedStyle(parent).fontSize);
    const seen = windowOf(parent);
    const lines = [...range.getClientRects()].filter(({ width, height }) => width > 1 && height > 1).map((box) => {
      const middle = (box.top + box.bottom) / 2 + scrollY;
      return { left: box.left, right: box.right, top: middle - size * 0.36, bottom: middle + size * 0.36 };
    }).filter(({ top, bottom }) => bottom > seen.top && top < seen.bottom);
    found.push({ text: node.data, parent, size, lines });
  }
  return found;
}

const shared = (a, b, from, to) => Math.min(a[to], b[to]) - Math.max(a[from], b[from]);
const meet = (a, b) => shared(a, b, 'left', 'right') > 1.5 && shared(a, b, 'top', 'bottom') > 1.5;
const across = (a, b, slack) => a.left < b.left - slack || a.right > b.right + slack;
const leaves = (a, b, slack) => across(a, b, slack) || a.top < b.top - slack || a.bottom > b.bottom + slack;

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

// Text that a box scrolls to is not cut there, and the boxes around that one say nothing of its height either.
function isCut(parent, lines) {
  let past = leaves;
  for (let box = parent; box !== null && box !== document.body; box = box.parentElement) {
    if (getComputedStyle(box).overflowX === 'visible') continue;
    if (scrolls(box)) past = across;
    if (lines.some((line) => past(line, boxOf(box), 1))) return true;
  }
  return false;
}

function outside(all, boxes) {
  const faults = [];
  for (const { text, parent, lines } of all) {
    const holder = parent.closest(boxes);
    const past = holder !== null && scrolls(holder) ? across : leaves;
    if (holder !== null && lines.some((line) => past(line, boxOf(holder), 2))) faults.push({ kind: 'leaves its field', what: nameOf(text) });
    if (isCut(parent, lines)) faults.push({ kind: 'cut', what: nameOf(text) });
  }
  return faults;
}

// Where each word of a text ends on the page, and how long it is.
function endsOf(node) {
  return [...node.data.matchAll(/[^\s\u00a0]+/g)].flatMap((word) => {
    const range = document.createRange();
    range.setStart(node, word.index);
    range.setEnd(node, word.index + word[0].length);
    const last = [...range.getClientRects()].at(-1);
    return last === undefined ? [] : [{ bottom: last.bottom, length: word[0].length }];
  });
}

function lastLines(within, blocks) {
  const faults = [];
  for (const block of within.querySelectorAll(blocks)) {
    if (!shows(block) || block.closest('.text, .line, .links, .tabs') !== null) continue;
    const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const ends = [];
    for (let node = walk.nextNode(); node !== null; node = walk.nextNode()) ends.push(...endsOf(node));
    const line = ends.at(-1)?.bottom - Number.parseFloat(getComputedStyle(block).fontSize) * 0.7;
    const below = ends.filter(({ bottom }) => bottom >= line).length;
    // A long address alone in a line is not the stray word this looks for.
    if (ends.length > 2 && below === 1 && ends.at(-1).length <= 15) faults.push({ kind: 'lone word', what: nameOf(block.textContent) });
  }
  return faults;
}

// The first rule that names a button gives the least size of its shorter side.
function pressed(within, rules) {
  const leastOf = (element) => rules.find(([selector]) => element.matches(selector))[1];
  return [...within.querySelectorAll(rules.map(([selector]) => selector).join(', '))].filter(shows).flatMap((element) => {
    const { width, height } = element.getBoundingClientRect();
    if (Math.min(width, height) >= leastOf(element) - 0.1) return [];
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

function empties(all, { fields, things: full }) {
  if (fields === undefined) return [];
  const things = [...document.querySelectorAll(full)].filter(shows).map(boxOf);
  const filled = [...things, ...all.flatMap(({ lines }) => lines)];
  return [...document.querySelectorAll(fields)].filter(shows).flatMap((field) => {
    const share = emptiest(field, filled);
    return share > 0.4 ? [{ kind: 'empty', what: `${nameOf(field.querySelector('h1, h2, h3').textContent)} is ${Math.round(share * 100)} % empty in one piece` }] : [];
  });
}

function firstScreen([phone, other]) {
  const first = document.querySelector(Math.min(innerWidth, innerHeight) < 560 ? phone : other);
  if (first === null || boxOf(first).bottom <= innerHeight + 1) return [];
  return [{ kind: 'first screen', what: `it ends at ${Math.round(boxOf(first).bottom)} px` }];
}

// eslint-disable-next-line no-unused-vars -- screens.mjs calls it by its name.
function look(shape) {
  const within = shape.within === undefined ? document.body : document.querySelector(shape.within);
  const all = runs(within, shape.unseen);
  const faults = [...overlaps(all), ...outside(all, shape.boxes), ...lastLines(within, shape.blocks), ...pressed(within, shape.pressed)];
  faults.push(...empties(all, shape));
  for (const { text, size } of all) if (size < 13.9) faults.push({ kind: 'small', what: `${nameOf(text)} has ${size} px` });
  const page = document.scrollingElement;
  if (page.scrollWidth > innerWidth + 1) faults.push({ kind: 'sideways', what: `the page is ${page.scrollWidth} px wide` });
  return [...faults, ...(shape.first === undefined ? [] : firstScreen(shape.first))];
}
