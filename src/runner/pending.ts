import { createHook } from 'node:async_hooks';
import { syncBuiltinESMExports } from 'node:module';

type Anything = (...args: unknown[]) => unknown;

function replace(owner: object, name: string, value: unknown): void {
  Object.defineProperty(owner, name, { value, writable: true, configurable: true });
}

function referenced(options: unknown): unknown {
  return typeof options === 'object' && options !== null ? { ...options, ref: true } : options;
}

function keepReferenced(owner: Record<string, Anything>, name: string, optionsAt: number): void {
  const original = owner[name]!;
  replace(owner, name, function (this: unknown, ...args: unknown[]) {
    if (args.length > optionsAt) args[optionsAt] = referenced(args[optionsAt]);
    return original.apply(this, args);
  });
}

// process.getActiveResourcesInfo() leaves out a timer or an immediate that does not hold the process, so the wait after the last call would not see one the rule left unreferenced, and its throw would come after the rule's result. The channel holds the runner whatever its timers do, so the runner keeps every timer referenced.
export function keepTimersReferenced(): void {
  const timeout = setTimeout(() => undefined, 0);
  const immediate = setImmediate(() => undefined);
  for (const made of [timeout, immediate]) replace(Object.getPrototypeOf(made), 'unref', function unref(this: unknown) { return this; });
  clearTimeout(timeout);
  clearImmediate(immediate);
  const promises = process.getBuiltinModule('node:timers/promises') as unknown as Record<string, Anything> & { scheduler: Record<string, Anything> };
  keepReferenced(promises, 'setTimeout', 2);
  keepReferenced(promises, 'setImmediate', 1);
  keepReferenced(promises, 'setInterval', 2);
  keepReferenced(promises.scheduler, 'wait', 1);
  syncBuiltinESMExports();
}

// process.getActiveResourcesInfo() does not list a pending Atomics.waitAsync either, so the runner counts the waits a rule leaves pending.
let waits = 0;
export function countAsyncWaits(): void {
  const original = Atomics.waitAsync;
  replace(Atomics, 'waitAsync', function waitAsync(...args: Parameters<typeof Atomics.waitAsync>) {
    const result = original(...args);
    if (result.async) {
      waits++;
      void result.value.then(() => {
        waits--;
      });
    }
    return result;
  });
}

// process.getActiveResourcesInfo() does not list the jobs that node:crypto sends to the thread pool, such as pbkdf2, scrypt and randomBytes, so the runner counts the requests that have not run their callback. Promises are left out of the hook, which keeps it from slowing a rule.
const requests = new Set<number>();
export function countRequests(): void {
  createHook({
    trackPromises: false,
    init: (id, type) => {
      if (/request$/i.test(type)) requests.add(id);
    },
    before: (id) => {
      requests.delete(id);
    },
    destroy: (id) => {
      requests.delete(id);
    },
  }).enable();
}

function counts(): Map<string, number> {
  const out = new Map<string, number>();
  for (const kind of process.getActiveResourcesInfo()) out.set(kind, (out.get(kind) ?? 0) + 1);
  if (requests.size > 0) out.set('pooled', requests.size);
  return out;
}

// The runner's own channel is open only once the first message arrives, so what it holds itself is counted then. Its start can still have a timer or an immediate pending at that moment, which ends soon after; counted as the runner's, it would hide the same kind left by the rule, so only handles are counted.
let own: Map<string, number> | null = null;
export function countOwn(): void {
  if (own !== null) return;
  own = counts();
  own.delete('Timeout');
  own.delete('Immediate');
}

export function leftBehind(): boolean {
  if (waits > 0) return true;
  for (const [kind, count] of counts()) if (count > (own?.get(kind) ?? 0)) return true;
  return false;
}
