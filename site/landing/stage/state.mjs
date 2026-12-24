// What the modules of the story share: the elements of the page, the record, and how far the visitor is.
import { Tree } from './tree.mjs';

export const $ = (selector, from = document) => from.querySelector(selector);
export const $$ = (selector, from = document) => [...from.querySelectorAll(selector)];

export const story = $('.story');
export const frame = $('.frame');
export const plain = $('#plain');
export const parts = Object.fromEntries($$('[data-part]', frame).map((el) => [el.dataset.part, el]));
export const tree = new Tree($('#tree'), $('#wild'));

// `landed` holds the ids of the changes the agent has made, `kept` those that Lawcheck let through, and `reached` counts slides.
export const fresh = () => ({
  at: 'reading',
  landed: [],
  kept: [],
  picked: new Set(),
  chosen: undefined,
  mouse: undefined,
  away: false,
  reached: 0,
  place: undefined,
});
export const state = fresh();

// `turn` is the token of the running animation, and a newer one ends it. `ending` finishes the second run of the agent at once.
export const now = { record: undefined, drawn: undefined, room: { roof: 0, floor: 0 }, turn: {}, ending: undefined, paused: false };

export const newTurn = () => (now.turn = {});

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// A screen too low for the story, such as a phone held sideways. The same query stands in style.css.
// It is asked anew each time, because WebKit still gives a kept query its old answer while it reports the new size.
export const low = () => matchMedia('(max-height: 559px) and (orientation: landscape)').matches;

export const later = (ms) => new Promise((done) => setTimeout(done, ms));
export const hear = (text) => ($('[data-hear]').textContent = text);
export const status = (text) => ($('[data-status]').textContent = text);
export const told = () => !['reading', 'ask'].includes(state.at);
export const focusOn = (selector) => $(selector).focus({ preventScroll: true });
export const word = (n) => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'][n];

// The plain part is closed until the visitor chooses it, so the text ends at the question. Without these scripts it is open.
export const closed = () => document.documentElement.classList.contains('gated');
export const open = () => document.documentElement.classList.remove('gated');
export const close = () => document.documentElement.classList.add('gated');

export function animate(duration, draw) {
  if (calm()) return draw(1), Promise.resolve();
  return new Promise((done) => {
    const born = performance.now();
    const step = (time) => {
      const t = Math.min(1, Math.max(0, (time - born) / duration));
      draw(t);
      if (t < 1) requestAnimationFrame(step);
      else done();
    };
    requestAnimationFrame(step);
  });
}
