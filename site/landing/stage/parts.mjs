// The parts of the page around the text, the page's own or as a change under edits/ made them.
// A part is never a stored picture: the browser runs that version of its file and shows what it returns.
import { edits, mend } from '../edits.mjs';
import { page } from '../page/page.js';
import { $, $$, frame, now, parts, plain, state, story, tree, word } from './state.mjs';

const NAMES = {
  brand: 'the logo',
  nav: 'the menu',
  check: 'what the check needs',
  license: 'the price and the license',
  languages: 'the number of languages',
  machine: 'where it runs',
  install: 'the install command',
  byline: 'the name of the author',
  footer: 'the footer',
};

export const editOf = (id) => [...edits, mend].find((edit) => edit.id === id);
export const recorded = (id) => [...now.record.edits, now.record.mended].find((edit) => edit.id === id);
export const passes = (id) => recorded(id).check.exit === 0;
export const orderOf = (id) => state.landed.indexOf(id) + 1;

const versions = new Map();

async function load({ id, part }) {
  const [draw] = Object.values(await import(`../edits/${id}/page/parts/${part}.js`));
  versions.set(id, draw);
}

export const loadVersions = () => Promise.all([...edits, mend].map(load));
export const loaded = () => versions.size === edits.length + 1;

// In one step: two texts in one place at once draw the eye to the change.
function put(part, html) {
  const el = parts[part];
  const kept = $$('.pick, .tag', el);
  el.innerHTML = html;
  el.append(...kept);
}

export const showTrue = (part) => put(part, page[part]());
export const showEdited = (id) => put(editOf(id).part, versions.get(id)());

// What stands on the page now: every edit until the law is written, and after that only what passed.
export const standing = () => (['reading', 'ask', 'shown'].includes(state.at) ? state.landed : state.kept);

function sources() {
  const files = { ...now.record.files };
  for (const id of standing()) Object.assign(files, recorded(id).files);
  return files;
}

const rowsOf = (text) => text.split('\n').map((row) => row.trim());

// The lines that the agent wrote, each with its file.
export const written = (id) =>
  Object.entries(recorded(id).files).flatMap(([file, text]) => {
    const before = new Set(rowsOf(now.record.files[file] ?? ''));
    return rowsOf(text)
      .filter((row) => row !== '' && !before.has(row))
      .map((row) => ({ file, text: row }));
  });

function boxes() {
  const from = frame.getBoundingClientRect();
  const boxOf = (el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left - from.left, right: r.right - from.left, top: r.top - from.top, bottom: r.bottom - from.top };
  };
  return Object.fromEntries(Object.entries(parts).map(([id, el]) => [id, boxOf(el)]));
}

export const shown = (part) => getComputedStyle(parts[part]).display !== 'none';
const seen = (part) => shown(part) && getComputedStyle(parts[part]).visibility !== 'hidden';

// The changes this screen has a part for: a phone leaves one out.
export const cast = () => edits.filter(({ part }) => shown(part));

// The text and the panels stand between the roof and the floor: under the parts at the top, above the install command.
export function measure() {
  const { width, height } = frame.getBoundingClientRect();
  story.style.setProperty('--crown', `${tree.measure(width, height)}px`);
  story.classList.toggle('short', tree.phone && height < 720 * tree.u);
  story.classList.toggle('tiny', tree.tiny);
  const found = boxes();
  const above = tree.upright ? ['nav', 'brand', 'check', 'license'].filter(seen).map((id) => found[id].bottom) : [12];
  const below = (tree.upright ? ['install', 'languages', 'machine'] : ['install']).filter(seen).map((id) => found[id].top - 14);
  now.room = { roof: Math.max(...above) + (tree.phone ? 24 * tree.u : 18), floor: Math.min(tree.crown - 6, ...below) };
  story.style.setProperty('--roof', `${now.room.roof}px`);
  story.style.setProperty('--floor', `${now.room.floor}px`);
  now.drawn = { width, height, boxes: found };
  if (state.at === 'reading') count(cast().length);
}

export function count(n) {
  $('[data-count]').textContent = n;
  $('[data-others]').textContent = word(n - 1);
}

export function plant(grow) {
  tree.build(now.drawn.boxes, sources());
  if (grow) tree.grow();
  else tree.repaint();
}

// A button that covers a part, for the visitor to press the part itself.
export function pickOn(part, label, press) {
  const button = document.createElement('button');
  Object.assign(button, { type: 'button', className: 'pick' });
  button.setAttribute('aria-label', label(NAMES[part]));
  button.addEventListener('click', () => press(button));
  parts[part].classList.add('pickable');
  parts[part].append(button);
  return button;
}

export function unpickable() {
  for (const el of Object.values(parts)) {
    el.classList.remove('pickable');
    $('.pick', el)?.remove();
  }
}

// The label is a number, "before", "after" or a verdict. A screen reader gets the same from the panel, so it is hidden there.
export function tag(id, text, kind = '') {
  const el = parts[editOf(id).part];
  el.classList.remove('good', 'judged');
  el.classList.add('wrong', ...(kind ? [kind] : []));
  $('.tag', el)?.remove();
  const label = document.createElement('i');
  Object.assign(label, { className: 'tag', textContent: text });
  label.setAttribute('aria-hidden', 'true');
  el.append(label);
}

export function untag() {
  for (const el of Object.values(parts)) {
    el.classList.remove('wrong', 'lit', 'judged', 'good');
    $('.tag', el)?.remove();
  }
}

// Where the visitor reads in the plain part, as a section and a share of it, or undefined for a visitor of the story: its slides keep their own place.
export function plainPlace() {
  if (plain.getBoundingClientRect().top >= innerHeight / 2) return undefined;
  const section = $$('#plain > section').findLast((el) => el.getBoundingClientRect().top < innerHeight / 2) ?? plain;
  const r = section.getBoundingClientRect();
  return { section, part: (innerHeight / 2 - r.top) / r.height };
}
