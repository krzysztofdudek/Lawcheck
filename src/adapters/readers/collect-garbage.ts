import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

// The trees a run gives back are garbage until V8 collects them, and it would collect them only when it next needs room, while the thread that watches reads the memory of the process now. So the run collects at once. Node gives a program no call for that unless it starts with --expose-gc; set while it runs, the flag gives the call to a new context.
export function collectGarbage(): void {
  try {
    setFlagsFromString('--expose-gc');
    (runInNewContext('gc') as () => void)();
  } catch {
    // Without the call the memory comes back when V8 next collects.
  }
}
