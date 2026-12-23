// The order in which a busy computer can wake a thread that waits for a flag, one step after another in one thread. The first wait is woken with nothing there, as the late notify of an earlier answer wakes it. The answer then comes just before the next touch of the flag, whichever that is. A wait that begins after it with the flag down would last for ever, and throws instead.
export function wokenEarly<T>(flag: Int32Array, answer: () => void, act: () => T): T {
  const { wait, store } = Atomics;
  let isWoken = false;
  let isAnswered = false;
  const next = () => {
    if (!isWoken || isAnswered) return;
    isAnswered = true;
    answer();
    store(flag, 0, 1);
  };
  const played = {
    store: (cells: Int32Array, at: number, value: number) => {
      next();
      return store(cells, at, value);
    },
    wait: (cells: Int32Array, at: number, value: number) => {
      next();
      isWoken = true;
      if (Atomics.load(cells, at) !== value) return 'not-equal';
      if (isAnswered) throw new Error('the answer is there, and the thread waits for ever');
      return 'ok';
    },
  };
  Object.assign(Atomics, played);
  try {
    return act();
  } finally {
    Object.assign(Atomics, { wait, store });
  }
}
