// Loaded with --require into the measured program, main thread and workers alike: each program it starts adds one line to the file BESIDE_STARTS names. Looking at /proc from outside misses a git that ends within one look.
const childProcess = require('node:child_process');
const { appendFileSync } = require('node:fs');
const { syncBuiltinESMExports } = require('node:module');

const FILE = process.env.BESIDE_STARTS;

function note(program) {
  appendFileSync(FILE, `${program}\n`);
}

if (FILE !== undefined) {
  const start = childProcess.ChildProcess.prototype.spawn;
  childProcess.ChildProcess.prototype.spawn = function (options) {
    note(options.file);
    return start.call(this, options);
  };
  for (const name of ['spawnSync', 'execFileSync', 'execSync']) {
    const own = childProcess[name];
    childProcess[name] = (program, ...rest) => {
      note(program);
      return own(program, ...rest);
    };
  }
  syncBuiltinESMExports();
}
