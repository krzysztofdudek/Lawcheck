// The few ways a test meets time. A wait ends on what the test asks for where something announces it; these are for where nothing does, or where the time itself is what the test is about.

// Looks every 20 ms until the condition holds or the time has passed: for a change no event announces, such as a process ending.
export async function looked(condition: () => boolean, ms: number): Promise<boolean> {
  const until = Date.now() + ms;
  while (!condition()) {
    if (Date.now() >= until) return condition();
    await lateBy(20);
  }
  return true;
}

// The time is the subject: a fake that answers this late, a signal sent this long after, a look this long for what must not come.
export function lateBy(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

// The next turn of the event loop.
export function turn(): Promise<void> {
  return new Promise((done) => setImmediate(done));
}

// Runs in a callback of the next turn, so what it throws is thrown there and not by a promise.
export function later(act: () => void): void {
  setImmediate(act);
}

// Takes the thread for this long, as a tool busy with its own work does.
export function block(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Acts every so often until stopped. It holds the process only when asked to.
export function every(ms: number, act: () => void, { hold = false } = {}): () => void {
  const timer = setInterval(act, ms);
  if (!hold) timer.unref();
  return () => clearInterval(timer);
}
