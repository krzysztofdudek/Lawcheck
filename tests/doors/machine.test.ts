import { test } from 'node:test';
import assert from 'node:assert/strict';
import { machineDoor } from '../../dist/adapters/machine/door.js';
import { heldClock } from '../simulator/machine.ts';

const WAIT_MS = 20;
const LONG_MS = 3_600_000;

test('test 1726: both sides of the machine door name the system of the computer, and a wait moves their clock by at least the time asked', async () => {
  for (const [side, door] of [['real', machineDoor()], ['held', heldClock(machineDoor())]] as const) {
    assert.equal(door.platform, process.platform, side);
    const before = door.now();
    await door.sleep(WAIT_MS);
    await door.sleep(0);
    // A timer of Node may end a millisecond early by the clock that Date.now() reads.
    assert.ok(door.now() - before >= WAIT_MS - 1, `${side}: ${door.now() - before} ms`);
  }
});

test('test 1727: the held clock of the machine door waits an hour without an hour passing', async () => {
  const door = heldClock(machineDoor());
  const before = door.now();
  const started = Date.now();
  await door.sleep(LONG_MS);
  assert.ok(door.now() - before >= LONG_MS, `${door.now() - before} ms`);
  assert.ok(Date.now() - started < LONG_MS / 2);
});

test('test 2028: two waits side by side share the time and end in the order of their ends on both sides of the machine door', async () => {
  for (const [side, door, ms] of [['real', machineDoor(), WAIT_MS], ['held', heldClock(machineDoor()), LONG_MS]] as const) {
    const before = door.now();
    const ended: string[] = [];
    await Promise.all([door.sleep(ms * 5).then(() => ended.push('long')), door.sleep(ms).then(() => ended.push('short'))]);
    assert.deepEqual(ended, ['short', 'long'], side);
    if (side === 'held') assert.ok(door.now() - before < ms * 6, `${door.now() - before} ms`);
  }
});
