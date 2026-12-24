// What stands in the middle after the question: one panel at a time, each opened by a button of the one before it.
import { prose } from '../edits.mjs';
import { mended, numbers, press, replay, scene, stop } from './checks.mjs';
import { escape } from './output.mjs';
import { editOf, measure, orderOf, passes, pickOn, plant, showEdited, showTrue, tag, unpickable, untag, written } from './parts.mjs';
import { $, $$, animate, calm, focusOn, frame, hear, later, newTurn, now, parts, state, status, story, told, tree } from './state.mjs';

export { mended };

export function go(at) {
  const first = !told();
  state.at = at;
  $$('[data-panel]').forEach((panel) => (panel.hidden = panel.dataset.panel !== at));
  $('[data-panels]').hidden = false;
  frame.dataset.at = at;
  story.classList.add('past');
  if (first) scrollTo({ top: 0, behavior: 'instant' });
  measure();
  enter[at]();
  if (!state.away) focusOn(`[data-panel="${at}"] h2`);
}

export function askLabel() {
  const n = state.picked.size;
  const saw = n === 0 ? 'I saw none.' : n === 1 ? 'I saw this one.' : `I saw these ${n}.`;
  $('[data-act="show"]').textContent = `${saw} Show me.`;
}

export function pickable() {
  const label = (name) => `I saw a change in ${name}`;
  for (const id of Object.keys(parts)) {
    const button = pickOn(id, label, () => {
      if (!state.picked.delete(id)) state.picked.add(id);
      button.setAttribute('aria-pressed', String(state.picked.has(id)));
      askLabel();
    });
    button.setAttribute('aria-pressed', 'false');
  }
}

export const wild = (chosen) =>
  state.landed.map((id) => ({ id, grown: 1, faint: chosen !== undefined && id !== chosen, bare: passes(id), rows: written(id) }));

export function truth() {
  newTurn();
  untag();
  unpickable();
  Object.keys(parts).forEach((part) => showTrue(part));
  if (!state.away) state.kept.forEach((id) => showEdited(id));
  tree.paint([]);
  plant(false);
}

const enter = {
  shown,
  pilot: truth,
  law() {
    truth();
    status('the law is written');
  },
  scene() {
    truth();
    scene();
  },
  replay() {
    truth();
    replay();
  },
  prose() {
    state.kept = state.kept.filter((id) => id !== prose.of);
    truth();
    status('agent done');
    stop(prose.of, 'judged', 1);
  },
};

function score() {
  const all = state.landed.length;
  const right = state.landed.filter((id) => state.picked.has(editOf(id).part)).length;
  const extra = state.picked.size - right;
  const saw = right === 0 ? `none of the ${all}` : right === all ? `all ${all}` : `${right} of ${all}`;
  const more = extra === 1 ? 'You marked 1 more, and it had not changed. ' : `You marked ${extra} more, and they had not changed. `;
  $('[data-score]').textContent = `You saw ${saw}.`;
  $('[data-extra]').textContent = extra === 0 ? '' : more;
}

async function shown() {
  unpickable();
  plant(false);
  score();
  state.landed.forEach((id, i) => tag(id, String(i + 1)));
  const buttons = numbers('shown', (id) => {
    tell(id, buttons);
    hear(`${editOf(id).saw} ${editOf(id).because}`);
    flip(id);
  });
  tell(state.landed[0], buttons);
  const mine = newTurn();
  await animate(1500, (t) => now.turn === mine && tree.paint(wild().map((entry) => ({ ...entry, grown: t }))));
  if (now.turn === mine) tree.paint(wild(state.chosen));
}

function tell(id, buttons) {
  state.chosen = id;
  press(buttons, id);
  const edit = editOf(id);
  const { file, text } = written(id).find((row) => row.text.includes(edit.line));
  $('[data-told]').innerHTML = `<b>${edit.saw}</b><pre>${escape(file)}\n<span class="plus">+ ${escape(text)}</span></pre>`;
  Object.values(parts).forEach((el) => el.classList.remove('lit'));
  parts[edit.part].classList.add('lit');
}

// Before and after, twice, so the eye can find the change.
async function flip(id) {
  const mine = newTurn();
  tree.paint(wild(id));
  state.landed.forEach((one, i) => {
    showEdited(one);
    tag(one, String(i + 1));
  });
  if (calm()) return;
  for (const text of ['before', 'after', 'before', 'after']) {
    if (text === 'before') showTrue(editOf(id).part);
    else showEdited(id);
    tag(id, text);
    await later(850);
    if (now.turn !== mine || state.at !== 'shown') return;
  }
  tag(id, String(orderOf(id)));
}
