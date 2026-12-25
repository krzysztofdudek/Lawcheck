// The second run of the agent, under the law: one change from the first line to the last, and then the others.
// Each verdict and each line of output is what record.json holds for that change.
import { mend, prose } from '../edits.mjs';
import { escape, finding, printed } from './output.mjs';
import { editOf, measure, orderOf, passes, pickOn, plant, recorded, showEdited, showTrue, tag, unpickable, untag, written } from './parts.mjs';
import { $, animate, calm, focusOn, frame, hear, later, newTurn, now, parts, state, status, tree, word } from './state.mjs';

export function numbers(name, choose) {
  const row = $(`[data-numbers="${name}"]`);
  row.replaceChildren(
    ...state.landed.map((id, i) => {
      const button = document.createElement('button');
      Object.assign(button, { type: 'button', textContent: i + 1 });
      button.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-label', `Change ${i + 1}`);
      button.addEventListener('click', () => choose(id));
      return button;
    }),
  );
  return [...row.children];
}

export const press = (buttons, id) => buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(state.landed[i] === id)));

// An edit under the law starts to grow, and it is cut. Gives false when something newer took its place on the way.
export async function stop(id, kind, pace) {
  const mine = newTurn();
  const entry = { id, kind, rows: written(id) };
  const paint = (moment) => now.turn === mine && tree.paint([{ ...entry, ...moment }]);
  tag(id, '…', kind);
  await animate(700 * pace, (t) => paint({ grown: t * 0.55 }));
  if (now.turn !== mine) return false;
  tag(id, 'stopped', kind);
  parts[editOf(id).part].classList.add('lit');
  await animate(900 * pace, (t) => paint({ grown: 0.55, cut: t }));
  return now.turn === mine;
}

function narrate({ title, color, saw, out, note }) {
  Object.assign($('[data-scene-title]'), { textContent: title, className: color });
  $('[data-scene-saw]').textContent = saw;
  $('[data-scene-out]').innerHTML = out;
  $('[data-scene-note]').textContent = note;
}

export function scene() {
  status('agent tries again');
  narrate({
    title: 'Stopped.',
    color: 'bad',
    saw: 'The footer takes its install command from another part of the page.',
    out: printed(recorded(mend.of).check),
    note: 'Lawcheck names the file, the line and the reason. The agent reads this before you see a pull request.',
  });
  $('[data-act="mend"]').hidden = false;
  $('[data-act="replay"]').hidden = true;
  stop(mend.of, '', 1);
}

export function mended() {
  const mine = newTurn();
  const { lines, check } = recorded(mend.id);
  const difference = lines.map((row) => `<span class="${row[0] === '+' ? 'plus' : 'minus'}">${escape(row)}</span>`).join('\n');
  state.kept = [mend.id];
  status('agent mended the footer');
  untag();
  showEdited(mend.id);
  plant(false);
  tag(mend.id, 'passed', 'good');
  narrate({
    title: 'Mended, and it passes.',
    color: 'good',
    saw: 'The footer keeps its command and takes it from the facts.',
    out: `${difference}\n\n${printed(check)}`,
    note: 'The footer looks the same as before. The difference is in the file.',
  });
  $('[data-act="mend"]').hidden = true;
  $('[data-act="replay"]').hidden = false;
  focusOn('[data-scene-title]');
  const entry = { id: mend.id, kind: 'good', rows: written(mend.id) };
  animate(1200, (t) => now.turn === mine && tree.paint([{ ...entry, grown: t }]));
}

export async function replay() {
  const buttons = numbers('replay', (id) => {
    now.ending?.();
    result(id, buttons);
    hear(recorded(id).check.output);
  });
  const mine = () => finish(buttons);
  now.ending = mine;
  mark(mend.of, buttons);
  $('[data-replay-go]').hidden = true;
  $('[data-replay-stop]').hidden = false;
  status('agent tries again');
  hear(`The agent makes the other ${word(state.landed.length - 1)} changes again, and Lawcheck checks each one.`);
  for (const id of state.landed.filter((one) => one !== mend.of)) {
    result(id, buttons);
    if (!(await judged(id))) return;
    await later(calm() ? 1800 : 1300);
    if (now.ending !== mine) return;
    untag();
  }
  mine();
}

async function judged(id) {
  if (!passes(id)) return stop(id, '', 0.6);
  state.kept.push(id);
  showEdited(id);
  tag(id, 'passed', 'good');
  plant(false);
  return true;
}

function mark(id, buttons) {
  const verdict = passes(id) ? 'passed' : 'stopped';
  const button = buttons[orderOf(id) - 1];
  button.classList.add(verdict);
  button.setAttribute('aria-label', `Change ${orderOf(id)}, ${verdict}`);
}

function headline(text, color) {
  Object.assign($('[data-replay-title]'), { textContent: text, className: color });
}

function result(id, buttons) {
  const { saw, found } = editOf(id);
  const passed = passes(id);
  press(buttons, id);
  mark(id, buttons);
  headline(passed ? 'Passed.' : 'Stopped.', passed ? 'good' : 'bad');
  $('[data-replay-saw]').textContent = passed ? saw : saw.replace(/\.$/, '? Not this time.');
  $('[data-replay-out]').innerHTML = printed(finding(recorded(id).check));
  $('[data-replay-found]').textContent = found;
}

function finish(buttons) {
  newTurn();
  now.ending = undefined;
  untag();
  const held = document.activeElement?.dataset.act === 'end';
  frame.dataset.at = 'tally';
  measure();
  const passed = state.landed.filter(passes);
  state.kept = [mend.id, ...passed];
  if (!state.away) state.kept.forEach((id) => showEdited(id));
  tree.paint([]);
  plant(false);
  state.landed.forEach((id) => mark(id, buttons));
  press(buttons, undefined);
  headline(`${state.landed.length - passed.length} stopped, ${passed.length} passed.`, '');
  $('[data-replay-saw]').textContent = 'The logo hangs upside down, and Lawcheck waters your plants.';
  $('[data-replay-out]').innerHTML = printed(recorded(prose.of).check);
  $('[data-replay-found]').textContent = "The check doesn't judge taste or truth, so both are mine to notice. Press each one to put it right.";
  unpickable();
  passed.forEach(canPutRight);
  $('[data-replay-go]').hidden = false;
  $('[data-replay-stop]').hidden = true;
  if (held) focusOn('[data-replay-title]');
  status('agent done');
}

function canPutRight(id) {
  const { part } = editOf(id);
  const label = (name) => `Put ${name} right`;
  pickOn(part, label, (button) => {
    state.kept = state.kept.filter((one) => one !== id);
    parts[part].classList.remove('pickable');
    focusOn('[data-replay-title]');
    button.remove();
    showTrue(part);
    plant(false);
    const more = state.kept.some((one) => one !== mend.id);
    const thanks = more ? 'Thank you. There is one more.' : 'Thank you. That is the kind of thing I still look at myself.';
    $('[data-replay-found]').textContent = thanks;
    hear(thanks);
  });
}
