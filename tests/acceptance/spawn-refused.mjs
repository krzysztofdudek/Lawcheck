// Stands in for a system that has no file handle or process left: node then gives spawn's caller a child with no streams, which emits error and never closes.
import { EventEmitter } from 'node:events';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';

const cp = createRequire(import.meta.url)('node:child_process');
const spawn = cp.spawn;
const code = process.env.LAWCHECK_TEST_REFUSAL;
let left = Number(process.env.LAWCHECK_TEST_REFUSALS ?? Infinity);

cp.spawn = function refused(program, ...rest) {
  if (!/^git(\.exe)?$/i.test(basename(program)) || left-- <= 0) return spawn.call(this, program, ...rest);
  const child = new EventEmitter();
  // Late enough for the memory watch to read at least once while the run goes on.
  setTimeout(() => child.emit('error', Object.assign(new Error(`spawn ${program} ${code}`), { code })), 100);
  return child;
};
// With no handle left, Linux cannot open the file it reads the memory of the process from.
if (code === 'EMFILE' || code === 'ENFILE') {
  process.memoryUsage.rss = () => {
    throw Object.assign(new Error(`${code}: uv_resident_set_memory`), { code });
  };
}
syncBuiltinESMExports();
