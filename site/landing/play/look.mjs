// Runs inside the page that play.mjs opens. It judges what a visitor sees at one moment, by what the browser paints,
// and it knows nothing of the page's own scripts: a fault in a filter of the page must not hide itself here.
const AIR = 6;
const SMALLEST = 13;
const SLIDES = '.first, .say, .ask, [data-panel="ask"]';

const squeeze = (text) => text.replace(/\s+/g, ' ').trim();
const crossing = (a, b) => ({
  left: Math.max(a.left, b.left),
  right: Math.min(a.right, b.right),
  top: Math.max(a.top, b.top),
  bottom: Math.min(a.bottom, b.bottom),
});
const some = (r, least = 1.5) => r.right - r.left > least && r.bottom - r.top > least;

function opacity(el) {
  let all = 1;
  for (let at = el; at; at = at.parentElement) all *= Number(getComputedStyle(at).opacity);
  return all;
}

function clipped(rect, el) {
  let r = crossing(rect, { left: 0, top: 0, right: innerWidth, bottom: innerHeight });
  for (let at = el; at && at !== document.body; at = at.parentElement) {
    if (getComputedStyle(at).overflowY !== 'visible') r = crossing(r, at.getBoundingClientRect());
  }
  return r;
}

function alphaOf(color) {
  if (color === 'transparent') return 0;
  const numbers = color.match(/[\d.]+/g);
  return numbers.length > 3 ? Number(numbers[3]) : 1;
}

// How solid an element is at one height, also when a gradient hides what is under it.
function solid(el, y) {
  const style = getComputedStyle(el);
  const written = style.backgroundImage.matchAll(/(rgba?\([^)]*\)|transparent)\s+(-?[\d.]+)px/g);
  const stops = [...written].map(([, color, at]) => ({ alpha: alphaOf(color), at: Number(at) }));
  if (!style.backgroundImage.startsWith('linear-gradient') || stops.length === 0) return alphaOf(style.backgroundColor);
  const down = y - el.getBoundingClientRect().top;
  const next = stops.findIndex((stop) => stop.at >= down);
  if (next === -1) return stops.at(-1).alpha;
  if (next === 0) return stops[0].alpha;
  const [a, b] = [stops[next - 1], stops[next]];
  return a.alpha + ((b.alpha - a.alpha) * (down - a.at)) / (b.at - a.at || 1);
}

// How much of a text shows at one point, through everything painted over it.
function shows(item, x, y) {
  let left = item.opacity;
  for (const over of document.elementsFromPoint(x, y)) {
    if (over === item.el || over.contains(item.el) || item.el.contains(over)) break;
    left *= 1 - solid(over, y) * Number(getComputedStyle(over).opacity);
  }
  return left;
}

function texts() {
  const found = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const el = node.parentElement;
    const text = squeeze(node.data);
    if (text === '' || el.closest('script, style, noscript') || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const line of range.getClientRects()) {
      // A line box is taller than its letters.
      const box = { left: line.left, right: line.right, top: line.top + line.height * 0.17, bottom: line.bottom - line.height * 0.17 };
      const rect = clipped(box, el);
      const [reading, plain] = [el.closest('.read') !== null, el.closest('#plain') !== null];
      if (some(rect)) found.push({ node, el, text, rect, opacity: opacity(el), reading, plain });
    }
  }
  return found;
}

function shown(item, rect = item.rect) {
  const { left, right, top, bottom } = rect;
  return Math.max(...[0.12, 0.5, 0.88].map((share) => shows(item, (left + right) / 2, top + (bottom - top) * share)));
}

const seen = (item, rect) => shown(item, rect) > 0.12;
const name = (item) => `"${item.text.slice(0, 34)}"`;

// Two lines with less than AIR between them, where both show.
function close(a, b) {
  const [upper, lower] = a.rect.top < b.rect.top ? [a, b] : [b, a];
  const [left, right] = [Math.max(a.rect.left, b.rect.left), Math.min(a.rect.right, b.rect.right)];
  if (right - left < 1.5 || lower.rect.top - upper.rect.bottom > AIR) return false;
  return shows(upper, (left + right) / 2, upper.rect.bottom - 2) > 0.3 && shows(lower, (left + right) / 2, lower.rect.top + 2) > 0.3;
}

function pairs(all, report) {
  for (const [i, a] of all.entries()) {
    for (const b of all.slice(i + 1)) {
      if (a.node === b.node) continue;
      const both = crossing(a.rect, b.rect);
      if (some(both) && seen(a, both) && seen(b, both)) report('overlap', `${name(a)} on ${name(b)}`);
      else if (a.reading !== b.reading && close(a, b)) report('close', `${name(a)} by ${name(b)}`);
    }
  }
}

function singles(all, { forNoScript, phone }, report) {
  const frame = document.querySelector('.frame').getBoundingClientRect();
  for (const item of all) {
    if (item.text.length > 20 && forNoScript.some((text) => text.includes(item.text)) && seen(item)) report('no-js text', name(item));
    const under = { ...item.rect, top: Math.max(item.rect.top, frame.bottom) };
    const above = { ...item.rect, bottom: Math.min(item.rect.bottom, frame.top) };
    if (item.reading && [under, above].some((rect) => some(rect) && seen(item, rect))) report('outside', name(item));
    if (item.plain && seen(item)) report('passed', name(item));
    if (phone && !item.plain && parseFloat(getComputedStyle(item.el).fontSize) < SMALLEST && seen(item)) report('small', name(item));
  }
}

function boxes(report) {
  for (const el of document.querySelectorAll('[data-panel] *')) {
    if (el.scrollHeight <= el.clientHeight + 3 || getComputedStyle(el).overflowY === 'visible') continue;
    if (el.checkVisibility({ visibilityProperty: true })) report('cut', `"${squeeze(el.textContent).slice(0, 34)}"`);
  }
}

// The slides that show, each with its strength from 0 to 1.
function slides(all) {
  return [...document.querySelectorAll(SLIDES)]
    .map((slide, i) => ({ i, strength: Math.max(0, ...all.filter((item) => slide.contains(item.el)).map((item) => shown(item))) }))
    .filter(({ strength }) => strength > 0.12);
}

window.look = (told) => {
  const faults = [];
  const report = (kind, what) => faults.push({ kind, what });
  const all = texts();
  pairs(all, report);
  singles(all, told, report);
  boxes(report);
  const panel = [...document.querySelectorAll('[data-panel]')].some((el) => el.checkVisibility({ visibilityProperty: true }));
  const sentence = all.find((item) => item.reading && seen(item));
  if (panel && sentence) report('column', `${name(sentence)} shows while a panel stands`);
  const button = document.querySelector('[data-act="show"]');
  const question = button.checkVisibility({ visibilityProperty: true }) && some(clipped(button.getBoundingClientRect(), button));
  const own = (el) => squeeze(el.innerHTML.replace(/<button[\s\S]*?<\/button>|<i[\s\S]*?<\/i>/g, ''));
  const parts = [...document.querySelectorAll('[data-part]')].map(own).join('|');
  return { faults, question, slides: slides(all), parts };
};

// What a screen reader was told last holds no sentence that does not show.
window.heard = () => {
  const said = squeeze(document.querySelector('[data-hear]').textContent);
  const hidden = [...document.querySelectorAll('.read p, .read h1')].filter((el) => getComputedStyle(el).display === 'none');
  const told = hidden.map((el) => squeeze(el.textContent)).filter((text) => said.includes(text));
  return told.map((text) => ({ kind: 'heard', what: `"${text.slice(0, 34)}"` }));
};

// Looks at every frame until stop() is called. A part that changes while a slide stands still is a fault too.
window.watch = (told) => {
  const found = [];
  let [frames, before, going] = [0, undefined, true];
  const still = (one) => one.some(({ strength }) => strength > 0.98);
  const frame = () => {
    if (!going) return;
    const { faults, slides: now, parts } = window.look(told);
    if (before && parts !== before.parts && still(now) && still(before.slides) && !told.calm) found.push({ kind: 'in sight', what: 'a part changed beside a sentence that stood still' });
    if (told.calm && now.some(({ strength }) => strength < 0.98)) found.push({ kind: 'moves', what: 'a slide fades' });
    found.push(...faults);
    before = { parts, slides: now };
    frames += 1;
    requestAnimationFrame(frame);
  };
  frame();
  window.stop = () => {
    going = false;
    return { found, frames };
  };
};
