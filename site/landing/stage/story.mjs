// Plays the story at the top of the page: slide after slide, while a scripted agent changes the parts around them.
// The question is the last slide, and the page ends there until the visitor chooses a way on.
import { askLabel, go, mended, pickable, truth, wild } from './panels.mjs';
import { cast, count, editOf, loaded, loadVersions, measure, passes, plainPlace, plant, showEdited, showTrue, shown, standing } from './parts.mjs';
import { Slides } from './slides.mjs';
import { $, $$, frame, fresh, now, parts, plain, state, story, tree } from './state.mjs';
import { calm, close, closed, focusOn, hear, later, low, open, status, told } from './state.mjs';

// Whoever reads the plain part finds it open again after a reload or on the way back to this page.
// Back at the story the address loses its #plain, or a reload would jump there.
// Safari throws after a hundred calls of replaceState in half a minute, so only a change is written.
function remember(reads) {
  if (Boolean(history.state?.reads) === reads) return;
  if (reads) history.replaceState({ reads }, '');
  else history.replaceState(null, '', location.pathname + location.search);
}

function goBack() {
  if (!state.place) return scrollTo({ top: 0, behavior: 'instant' });
  const { section, part } = state.place;
  const r = section.getBoundingClientRect();
  scrollBy({ top: r.top + part * r.height - innerHeight / 2, behavior: 'instant' });
}

// A turned tablet or a resized window: the same moment of the story, laid out again.
// Safari's bar comes here too when it folds, and changes nothing, because the frame keeps its height.
function turned() {
  if (low()) return pause();
  const { width, height } = frame.getBoundingClientRect();
  if (!now.paused && now.drawn && now.drawn.width === width && now.drawn.height === height) return;
  now.paused = false;
  measure();
  if (!told()) slides.restore();
  goBack();
  if (narrowed()) return;
  plant(false);
  if (state.at === 'shown') tree.paint(wild(state.chosen));
}

// The new screen has no room for a part that has changed, so that change leaves the story.
function narrowed() {
  const gone = state.landed.filter((id) => !shown(editOf(id).part));
  if (gone.length === 0) return false;
  for (const id of gone) showTrue(editOf(id).part);
  for (const list of ['landed', 'kept']) state[list] = state[list].filter((id) => !gone.includes(id));
  if (state.at === 'reading') return false;
  count(state.landed.length);
  if (!['shown', 'replay'].includes(state.at)) return false;
  go(state.at);
  return true;
}

// On a screen too low the story waits, and it goes on from the same place when there is room again.
function pause() {
  if (!now.paused) {
    now.paused = true;
    if (now.drawn) goBack();
  }
  state.place = plainPlace();
  if (state.place) open();
  remember(state.place !== undefined);
}

const gap = (box, { x, y }) => Math.hypot(Math.max(0, box.left - x, x - box.right), Math.max(0, box.top - y, y - box.bottom));

function free() {
  const busy = (el) => el.matches(':focus-within') || (matchMedia('(hover: hover)').matches && el.matches(':hover'));
  return cast().filter((edit) => !state.landed.includes(edit.id) && !busy(parts[edit.part]));
}

// The part farthest from the eye: from the mouse, when it moved a moment ago, else from the middle. A touch says nothing.
function farthest() {
  const { drawn, room } = now;
  const pointed = state.mouse && performance.now() - state.mouse.when < 4000;
  const eye = pointed ? state.mouse : { x: drawn.width / 2, y: (room.roof + room.floor) / 2 };
  return free().sort((a, b) => gap(drawn.boxes[b.part], eye) - gap(drawn.boxes[a.part], eye))[0];
}

function land(edit) {
  state.landed.push(edit.id);
  showEdited(edit.id);
}

// Between two slides the middle is empty for a moment, and the agent changes a part then.
// The eye is busy with what comes next, and a change in a blink is the hardest to see.
function reading() {
  if (!loaded() || slides.reached <= state.reached) return;
  state.reached = slides.reached;
  if (state.reached === slides.last) return ask();
  const due = Math.round((state.reached * cast().length) / slides.last);
  for (let edit = farthest(); edit && state.landed.length < due; edit = farthest()) land(edit);
  plant(false);
}

function arrived(step) {
  if (!state.keys || state.away) return;
  if (step === slides.last) return focusOn('#ask');
  const shows = [...slides.all[step].children].filter((el) => getComputedStyle(el).display !== 'none');
  hear(shows.map((el) => el.textContent.trim()).join(' '));
}

function read() {
  turned();
  if (now.paused) return;
  state.place = closed() ? undefined : plainPlace();
  if (!told()) slides.show();
  if (state.at === 'reading') reading();
  const away = frame.getBoundingClientRect().bottom < 60;
  if (away !== state.away) leave(away);
}

// Whoever scrolls past gets the true page back.
function leave(away) {
  state.away = away;
  remember(away);
  if (away) now.ending?.();
  for (const id of standing()) {
    if (away) showTrue(editOf(id).part);
    else showEdited(id);
  }
}

// The question comes next, and the changes that still wait are made in the last blink.
function ask() {
  state.at = 'ask';
  frame.dataset.at = 'ask';
  for (const edit of cast()) if (!state.landed.includes(edit.id)) land(edit);
  // The harmless change gets the last number, so the second run ends on it.
  state.landed.sort((a, b) => passes(a) - passes(b));
  plant(false);
  count(state.landed.length);
  status('agent done');
  pickable();
  askLabel();
}

const scrollTowards = (el) => el.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' });

function again() {
  truth();
  Object.assign(state, fresh());
  $$('[data-panel]').forEach((panel) => (panel.hidden = true));
  $('[data-panels]').hidden = true;
  frame.removeAttribute('data-at');
  story.classList.remove('past');
  close();
  status('agent at work on this page');
  scrollTo({ top: 0, behavior: 'instant' });
  measure();
  slides.jump(0);
  plant(true);
}

const acts = {
  next: () => slides.go(1),
  show() {
    if (state.at === 'reading') ask();
    open();
    go('shown');
  },
  plain() {
    open();
    focusOn('#plain');
    scrollTowards(plain);
  },
  pilot: () => go('pilot'),
  law: () => go('law'),
  scene: () => go('scene'),
  mend: mended,
  replay: () => go('replay'),
  end: () => now.ending?.(),
  prose: () => go('prose'),
  try() {
    focusOn('#try');
    scrollTowards($('#try'));
  },
  again,
};

async function copy(button) {
  await navigator.clipboard.writeText(button.parentElement.querySelector('code').textContent);
  button.textContent = 'Copied';
  hear('Copied');
  await later(1400);
  button.textContent = 'Copy';
}

for (const box of $$('.copy')) {
  const button = document.createElement('button');
  Object.assign(button, { type: 'button', textContent: 'Copy' });
  button.dataset.copy = '';
  box.append(button);
}

document.addEventListener('click', async (event) => {
  const link = event.target.closest('a[href^="#"]');
  if (link && inPlain(link.hash)) open();
  const button = event.target.closest('[data-copy]');
  if (button) copy(button);
  const act = event.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  // A key or a screen reader presses without a pointer.
  if (event.detail === 0) state.keys = true;
  if (act !== 'next') await ready;
  acts[act]();
});
addEventListener('hashchange', () => {
  if (!closed() || !inPlain(location.hash)) return;
  open();
  $(location.hash).scrollIntoView();
});
addEventListener('pointermove', (event) => {
  if (event.pointerType === 'mouse') state.mouse = { x: event.clientX, y: event.clientY, when: performance.now() };
}, { passive: true });
addEventListener('pointerdown', () => (state.keys = false));
addEventListener('keydown', () => (state.keys = true), { capture: true });

const slides = new Slides(story, { moves: () => closed() && !told() && !now.paused, calm, arrive: arrived });
const inPlain = (hash) => hash.length > 1 && plain.contains(document.getElementById(hash.slice(1)));
const ready = begin();

// The tree is measured in letters, so it waits for them, but not for long: without them it is drawn in the system's own.
const letters = () => Promise.race([Promise.allSettled(['500 8px "JetBrains Mono"', '400 16px Inter'].map((font) => document.fonts.load(font))), later(1500)]);

async function begin() {
  if (!history.state?.reads && !inPlain(location.hash) && plain.getBoundingClientRect().top > 0) close();
  try {
    now.record = await fetch(new URL('../record.json', import.meta.url)).then((answer) => answer.json());
    await letters();
    if (!low()) {
      measure();
      plant(true);
    }
    await loadVersions();
  } catch (error) {
    open();
    throw error;
  }
}

await ready;
if (document.readyState !== 'complete') await new Promise((done) => addEventListener('load', done, { once: true }));
await later(50);
// By now the browser has gone back to where the visitor was. At the top the story begins, whatever the address or the last visit says.
if (scrollY < 5) close();
let waiting = false;

// The story scrolls while it is told, and the page after that.
function scrolled() {
  if (waiting) return;
  waiting = true;
  requestAnimationFrame(() => {
    waiting = false;
    read();
  });
}

story.addEventListener('scroll', scrolled, { passive: true });
addEventListener('scroll', scrolled, { passive: true });
addEventListener('resize', read);
read();
