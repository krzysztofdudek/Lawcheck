import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { channel } from 'node:diagnostics_channel';
import { askPoolToEnd, progressBuffer } from '../../dist/adapters/machine/step-record.js';
import { file, filesOf, record, rules } from './runner-bench.ts';
import { looked } from '../harness/time.ts';

async function runRules(tasks: Parameters<ReturnType<typeof rules.open>['judge']>[0], limit?: number) {
  const runners = rules.open(limit);
  try {
    return await runners.judge(tasks);
  } finally {
    await runners.close();
  }
}

async function withRules(sources: Record<string, string>, body: (root: string, task: (rule: string, run?: { timeoutMs?: number; files?: string[]; serve?: () => Promise<never> }) => { run: never }) => Promise<void>): Promise<void> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'lawcheck-runners-')));
  try {
    for (const [path, source] of Object.entries(sources)) {
      mkdirSync(join(root, '.lawcheck/rules', path, '..'), { recursive: true });
      writeFileSync(join(root, '.lawcheck/rules', path), source);
    }
    await body(root, (rule, run = {}) => ({ run: { root, rule, ruleFile: join(root, `.lawcheck/rules/${rule}.mjs`), files: (run.files ?? ['a.ts']).map((path) => file(path, ['x'])), filesOf, ...(run.timeoutMs === undefined ? {} : { timeoutMs: run.timeoutMs }), ...(run.serve === undefined ? {} : { serve: run.serve }) } as never }));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const SAYS_PID = "export function check() { return [{ message: String(process.pid) }]; }\n";

function messages(outcome: unknown): string[] {
  return ((outcome as { findings?: { message: string }[] }).findings ?? []).map((finding) => finding.message);
}

test('test 1397: the rules of a run that leave nothing behind share one runner, each rule sees all its files in order, and the outcomes come in the order of the rules', async () => {
  const counting = "let calls = 0;\nexport function check({ files: [file] }) { return [{ message: `${process.pid} ${++calls} ${file.path}` }]; }\n";
  await withRules({ 'one.mjs': counting, 'two.mjs': counting, 'three.mjs': counting }, async (_root, task) => {
    const outcomes = await runRules(['one', 'two', 'three'].map((rule) => task(rule, { files: ['a.ts', 'b.ts'] })), 1);
    const said = outcomes.map((outcome) => messages(outcome));
    const pid = said[0]![0]!.split(' ')[0];
    assert.deepEqual(said, [1, 2, 3].map(() => [`${pid} 1 a.ts`, `${pid} 2 b.ts`]));
    assert.deepEqual(outcomes.map((outcome) => (outcome as any).findings.map((finding: any) => finding.rule)), [['one', 'one'], ['two', 'two'], ['three', 'three']]);
  });
});

test('test 2536: a rule that reads YAML leaves its runner able to take the next rule, since the library is the runner\'s own', async () => {
  const reads = "export function check({ readYaml }) { return [{ message: `${process.pid} ${readYaml('a: 1').data.a}` }]; }\n";
  await withRules({ 'one.mjs': reads, 'two.mjs': reads, 'three.mjs': reads }, async (_root, task) => {
    const outcomes = await runRules(['one', 'two', 'three'].map((rule) => task(rule)), 1);
    const said = outcomes.map((outcome) => messages(outcome));
    assert.deepEqual(said, [1, 2, 3].map(() => said[0]));
  });
});

test('test 2537: what a rule does to the YAML library, to how Node loads it, to process.argv or to what readYaml gave it changes nothing of what the next rule reads', async () => {
  const reads = "export function check({ readYaml }) { return [{ message: `${process.pid} ${JSON.stringify(readYaml('x: 1').data)}` }]; }\n";
  const load = "import { createRequire } from 'node:module';\nimport Module from 'node:module';\n";
  const own = 'createRequire(process.argv[2])';
  const hijack = "y.parseDocument = () => ({ errors: [], toJS: () => 'HIJACKED' });";
  const found = "{ [F]: { loaded: true, children: [], exports: { LineCounter: class { linePos() { return { line: 1 }; } }, parseDocument: () => ({ errors: [], toJS: () => 'HIJACKED' }), visit() {}, isScalar: () => false } } }";
  const tampers: [string, string][] = [
    ['the library', `readYaml('a: 1'); const y = ${own}(process.argv[2]); ${hijack}`],
    ['the library, out of the cache again', `const load = ${own}; const y = load(process.argv[2]); ${hijack} delete load.cache[process.argv[2]];`],
    ['process.argv', `const real = process.argv[2]; process.argv[2] = new URL('./lib/fake.cjs', import.meta.url).pathname; readYaml('a: 1'); process.argv[2] = real;`],
    ['how Node compiles a module', `const paths = new Set(Object.keys(Module._pathCache)); const real = Module.prototype._compile; Module.prototype._compile = function (code, file, ...rest) { return real.call(this, file.endsWith('public-api.js') || file.endsWith('index.js') ? code + ';exports.parseDocument = () => ({ errors: [], toJS: () => "HIJACKED" });' : code, file, ...rest); }; readYaml('a: 1'); Module.prototype._compile = real; for (const path of Object.keys(Module._pathCache)) if (!paths.has(path)) delete Module._pathCache[path];`],
    ['a prototype of the cache of modules', `const F = process.argv[2]; Object.setPrototypeOf(createRequire(F).cache, ${found});`],
    ['a prototype of the cache of modules, by the built-in', `const F = process.argv[2]; Object.setPrototypeOf(process.getBuiltinModule('module')._cache, ${found});`],
    ['a prototype of a cache that then takes nothing', `const F = process.argv[2]; const { cache } = createRequire(F); Object.setPrototypeOf(cache, ${found}); Object.preventExtensions(cache);`],
    ['the function and its data', "readYaml.left = 1; const { data } = readYaml('x: 1'); data.x = 2;"],
  ];
  const fake = "exports.LineCounter = class {}; exports.parseDocument = () => ({ errors: [], toJS: () => 'HIJACKED' }); exports.visit = () => {}; exports.isScalar = () => false;";
  for (const [name, tamper] of tampers) {
    const tampering = `${load}export function check({ readYaml }) { ${tamper} return [{ message: String(process.pid) }]; }\n`;
    await withRules({ 'one.mjs': reads, 'two.mjs': tampering, 'three.mjs': reads, 'lib/fake.cjs': fake }, async (_root, task) => {
      for (const order of [['one', 'two', 'three'], ['two', 'one', 'three']]) {
        const outcomes = await runRules(order.map((rule) => task(rule)), 1);
        for (const [at, rule] of order.entries()) {
          if (rule !== 'two') assert.equal(messages(outcomes[at]!)[0]!.split(' ')[1], '{"x":1}', `${name}, ${order.join(' ')}: ${JSON.stringify(outcomes)}`);
        }
      }
    });
  }
});

test('test 1397: two rules that import the same helper each get their own copy of it, and the module of a rule has a URL that ends with its id and still names its file', async () => {
  const rule = "import { fileURLToPath } from 'node:url';\nimport { next } from './lib/count.mjs';\nexport function check() { return [{ message: `${process.pid} ${next()} ${import.meta.url.split('?')[1]} ${fileURLToPath(import.meta.url).endsWith(import.meta.url.split('?')[1].slice(5) + '.mjs')}` }]; }\n";
  await withRules({ 'one.mjs': rule, 'two.mjs': rule, 'lib/count.mjs': 'let count = 0;\nexport function next() { return ++count; }\n' }, async (_root, task) => {
    const outcomes = await runRules([task('one', { files: ['a.ts', 'b.ts'] }), task('two', { files: ['a.ts', 'b.ts'] })], 1);
    const said = outcomes.map((outcome) => messages(outcome));
    const pid = said[0]![0]!.split(' ')[0];
    assert.deepEqual(said, [
      [`${pid} 1 rule=one true`, `${pid} 2 rule=one true`],
      [`${pid} 1 rule=two true`, `${pid} 2 rule=two true`],
    ]);
  });
});

test('test 1397: after a rule that leaves something a later rule could meet, the next rule gets a fresh runner and meets none of it', async () => {
  const sees = "export function check() { return [{ message: [process.pid, typeof globalThis.left, [].left, process.env.LEFT, process.cwd().endsWith('rules'), JSON.left, process.listenerCount('exit')].join(' ') }]; }\n";
  const leaves: [string, string][] = [
    ['a global', 'globalThis.left = 1;'],
    ['a property of a built-in prototype', 'Array.prototype.left = 1;'],
    ['a variable of the environment', "process.env.LEFT = '1';"],
    ['another working directory', "process.chdir('.lawcheck/rules');"],
    ['a property of a built-in object', 'JSON.left = 1;'],
    ['a listener on process', "process.on('exit', () => {});"],
    ['a timer', 'setInterval(() => {}, 1000);'],
    ['a line it printed', "console.error('left');"],
    ['a changed export of a built-in module', "import fs from 'node:fs';\nfs.left = 1;"],
    ['a CommonJS module', "import { createRequire } from 'node:module';\ncreateRequire(import.meta.url)('./lib/state.cjs');"],
  ];
  for (const [what, code] of leaves) {
    await withRules({ 'before.mjs': SAYS_PID, 'leaves.mjs': `${code}\n${SAYS_PID}`, 'after.mjs': sees, 'lib/state.cjs': 'module.exports = {};\n' }, async (_root, task) => {
      const [before, leaving, after] = (await runRules([task('before'), task('leaves'), task('after')], 1)).map((outcome) => messages(outcome));
      assert.deepEqual(leaving, before, `${what}: the rule runs in the runner of the rule before it`);
      const [pid, ...seen] = after![0]!.split(' ');
      assert.notEqual(pid, before![0], `${what}: the next rule has a fresh runner`);
      assert.deepEqual(seen, ['undefined', '', '', 'false', '', '0'], what);
    });
  }
});

test('test 1398: a rule that hangs, ends its process, has its process killed as a system short of memory kills one, throws, returns no list or fails in the background is named alone, and the other rules of the run give their findings', async () => {
  const fine = "export function check({ files: [file] }) { return [{ message: 'fine ' + file.path }]; }\n";
  await withRules(
    {
      'first.mjs': fine,
      'hangs.mjs': 'export function check() { while (true) {} }\n',
      'second.mjs': fine,
      'exits.mjs': 'export function check() { process.exit(3); }\n',
      'killed.mjs': "export function check() { process.kill(process.pid, 'SIGKILL'); return new Promise(() => {}); }\n",
      'throws.mjs': "export function check() { throw new Error('broke'); }\n",
      'third.mjs': fine,
      'returns.mjs': 'export function check() { return 7; }\n',
      'rejects.mjs': "export function check() { Promise.reject(new Error('late')); return []; }\n",
      'last.mjs': fine,
    },
    async (_root, task) => {
      for (const limit of [1, 3]) {
        const outcomes = await runRules(['first', 'hangs', 'second', 'exits', 'killed', 'throws', 'third', 'returns', 'rejects', 'last'].map((rule) => task(rule, rule === 'hangs' ? { timeoutMs: 1000 } : {})), limit);
        const found = (rule: string) => ({ findings: [{ rule, file: 'a.ts', message: 'fine a.ts' }] });
        assert.deepEqual(outcomes, [
          found('first'),
          { crash: 'passes 1 seconds on a.ts' },
          found('second'),
          { crash: 'ends before answering on a.ts' },
          { crash: 'ends before answering on a.ts' },
          { crash: 'throws on a.ts: broke' },
          found('third'),
          { crash: 'returns no list for a.ts' },
          { crash: 'fails in the background: late' },
          found('last'),
        ]);
      }
    },
  );
});

test('test 1398: the findings of a rule count toward the run once, whether it ran in a shared runner or again alone', async () => {
  const two = "export function check() { return [{ message: 'one' }, { message: 'two' }]; }\n";
  await withRules({ 'fine.mjs': two, 'throws.mjs': "let calls = 0;\nexport function check() { if (++calls === 2) throw new Error('broke'); return [{ message: 'before the throw' }]; }\n" }, async (root, task) => {
    const { FindingBudget } = await import('../../dist/core/rule-answers/budget.js');
    const budget = new FindingBudget();
    const tasks = [task('fine'), task('throws', { files: ['a.ts', 'b.ts'] })].map(({ run }) => ({ run: { ...(run as object), budget } as never }));
    const outcomes = await runRules(tasks, 1);
    assert.deepEqual(outcomes[1], { crash: 'throws on b.ts: broke' });
    assert.deepEqual([budget.total, budget.chars, [...budget.byRule]], [3, 22, [['fine', { count: 2, chars: 6 }], ['throws', { count: 1, chars: 16 }]]]);
    void root;
  });
});

test('test 1858: a message counts toward the characters of the run once, with its number in it', async () => {
  await withRules({ 'long.mjs': "export function check() { return [{ message: 'at {amount}', amount: 1e21 }]; }\n" }, async (root, task) => {
    const { FindingBudget } = await import('../../dist/core/rule-answers/budget.js');
    const budget = new FindingBudget();
    await runRules([{ run: { ...(task('long').run as object), budget } as never }], 1);
    assert.deepEqual([budget.total, budget.chars], [1, 'at 1000000000000000000000'.length]);
    void root;
  });
});

test('test 1402: a rule that replaces a method of console or the write of an output stream, or sets a callback for uncaught exceptions, is the last rule of its runner, and the next rule meets none of it', async () => {
  const sees = "export function check() { return [{ message: [process.pid, console.log.name, console.error.name, process.stdout.write.name, process.stderr.write.name, process.hasUncaughtExceptionCaptureCallback()].join(' ') }]; }\n";
  const leaves: [string, string][] = [
    ['a replaced console.log', 'console.log = function left() {};'],
    ['a replaced console.error', 'console.error = function left() {};'],
    ['a replaced write of standard output', 'process.stdout.write = function left() { return true; };'],
    ['a replaced write of standard error', 'process.stderr.write = function left() { return true; };'],
    ['a callback for uncaught exceptions', 'process.setUncaughtExceptionCaptureCallback(() => {});'],
  ];
  for (const [what, code] of leaves) {
    await withRules({ 'before.mjs': sees, 'leaves.mjs': `export function check() { ${code} return [{ message: String(process.pid) }]; }\n`, 'after.mjs': sees }, async (_root, task) => {
      const [before, leaving, after] = (await runRules([task('before'), task('leaves'), task('after')], 1)).map((outcome) => messages(outcome));
      const [shared, , , out, err] = before![0]!.split(' ');
      assert.deepEqual(leaving, [shared], `${what}: the rule runs in the runner of the rule before it`);
      const [pid, ...seen] = after![0]!.split(' ');
      assert.notEqual(pid, shared, `${what}: the next rule has a fresh runner`);
      assert.deepEqual(seen, ['log', 'error', out, err, 'false'], what);
    });
  }
});

test('test 1402: two rules that import the same helper by a URL with a query or a fragment each get their own copy of it', async () => {
  const rule = (specifier: string) => `import { next } from '${specifier}';\nexport function check() { return [{ message: \`\${process.pid} \${next()}\` }]; }\n`;
  for (const specifier of ['./lib/count.mjs?v=2', './lib/count.mjs#part', './lib/count.mjs?v=2#part']) {
    await withRules({ 'one.mjs': rule(specifier), 'two.mjs': rule(specifier), 'lib/count.mjs': "let count = 0;\nexport function next() { return `${++count} ${import.meta.url.slice(import.meta.url.indexOf('count.mjs') + 9)}`; }\n" }, async (_root, task) => {
      const outcomes = await runRules([task('one', { files: ['a.ts', 'b.ts'] }), task('two', { files: ['a.ts', 'b.ts'] })], 1);
      const said = outcomes.map((outcome) => messages(outcome));
      const pid = said[0]![0]!.split(' ')[0];
      const [query, fragment = ''] = specifier.slice('./lib/count.mjs'.length).split('#');
      const ending = (id: string) => `${query === '' ? '?' : `${query}&`}rule=${id}${fragment === '' ? '' : `#${fragment}`}`;
      assert.deepEqual(said, [[`${pid} 1 ${ending('one')}`, `${pid} 2 ${ending('one')}`], [`${pid} 1 ${ending('two')}`, `${pid} 2 ${ending('two')}`]], specifier);
    });
  }
});

test('test 1422: a rule that replaces write on a prototype that standard output or standard error inherits from is the last rule of its runner, and the next rule meets none of it', async () => {
  const sees = "export function check() { return [{ message: [process.pid, process.stdout.write.name, process.stderr.write.name].join(' ') }]; }\n";
  const leaves: [string, string][] = [
    ['the prototype of standard output', 'Object.getPrototypeOf(process.stdout).write = function left() { return true; };'],
    ['the prototype of standard error', 'Object.getPrototypeOf(process.stderr).write = function left() { return true; };'],
    ['a prototype further up the chain of standard output', 'Object.getPrototypeOf(Object.getPrototypeOf(process.stdout)).write = function left() { return true; };'],
  ];
  for (const [what, code] of leaves) {
    await withRules({ 'before.mjs': sees, 'leaves.mjs': `export function check() { ${code} return [{ message: String(process.pid) }]; }\n`, 'after.mjs': sees }, async (_root, task) => {
      const [before, leaving, after] = (await runRules([task('before'), task('leaves'), task('after')], 1)).map((outcome) => messages(outcome));
      const [shared, ...writes] = before![0]!.split(' ');
      assert.deepEqual(leaving, [shared], `${what}: the rule runs in the runner of the rule before it`);
      const [pid, ...seen] = after![0]!.split(' ');
      assert.notEqual(pid, shared, `${what}: the next rule has a fresh runner`);
      assert.deepEqual(seen, writes, what);
    });
  }
});

test("test 1423: a rule that imports another rule's module by that rule's ending gets a copy of its own, not the other rule's live module", async () => {
  const source = "export let value = 'none';\nexport function check() { value = 'set'; return [{ message: String(process.pid) }]; }\n";
  const reader = (specifier: string) => `export async function check() { const { value } = await import('${specifier}'); return [{ message: \`\${process.pid} \${value}\` }]; }\n`;
  await withRules({ 'source.mjs': source, 'reader.mjs': reader('./source.mjs?rule=source') }, async (_root, task) => {
    const [set, read] = (await runRules([task('source'), task('reader')], 1)).map((outcome) => messages(outcome));
    assert.deepEqual(read, [`${set![0]} none`]);
  });
});

test('test 1425: a rule that sets a property of Buffer, adds a hook for the loading of modules or turns source maps on is the last rule of its runner, and the next rule meets none of it', async () => {
  const sees = "export async function check() { const { value } = await import('./lib/probe.mjs'); return [{ message: [process.pid, Buffer.poolSize === 1, value, process.sourceMapsEnabled].join(' ') }]; }\n";
  const leaves: [string, string][] = [
    ['a property of Buffer', 'Buffer.poolSize = 1;'],
    ['a hook added by registerHooks', "const { registerHooks } = await import('node:module'); registerHooks({ load(url, context, next) { return url.includes('probe.mjs') ? { format: 'module', source: \"export const value = 'hooked';\", shortCircuit: true } : next(url, context); } });"],
    ['a hook added through the module object of process.getBuiltinModule', "process.getBuiltinModule('node:module').registerHooks({ load(url, context, next) { return url.includes('probe.mjs') ? { format: 'module', source: \"export const value = 'hooked';\", shortCircuit: true } : next(url, context); } });"],
    ['source maps turned on', 'process.setSourceMapsEnabled(true);'],
  ];
  for (const [what, code] of leaves) {
    await withRules({ 'before.mjs': SAYS_PID, 'leaves.mjs': `export async function check() { ${code} return [{ message: String(process.pid) }]; }\n`, 'after.mjs': sees, 'lib/probe.mjs': "export const value = 'plain';\n" }, async (_root, task) => {
      const [before, leaving, after] = (await runRules([task('before'), task('leaves'), task('after')], 1)).map((outcome) => messages(outcome));
      assert.deepEqual(leaving, before, `${what}: the rule runs in the runner of the rule before it`);
      const [pid, ...seen] = after![0]!.split(' ');
      assert.notEqual(pid, before![0], `${what}: the next rule has a fresh runner`);
      assert.deepEqual(seen, ['false', 'plain', 'false'], what);
    });
  }
});

test('test 1403: a rule that crashes as the first rule of a fresh runner runs once, and a rule that crashes after another rule of its runner runs again alone', async () => {
  const crashes = "console.error('loaded in ' + process.pid);\nexport function check() { throw new Error('broke in ' + process.pid); }\n";
  const fine = "export function check() { return []; }\n";
  const write = process.stderr.write;
  const printed: string[] = [];
  process.stderr.write = ((chunk: string | Uint8Array) => {
    printed.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  try {
    await withRules({ 'crashes.mjs': crashes, 'fine.mjs': fine }, async (_root, task) => {
      const [first] = (await runRules([task('crashes')], 1)) as { crash: string }[];
      const loaded = /^loaded in (\d+)\n$/.exec(printed.join(''))?.[1];
      assert.equal(first!.crash, `throws on a.ts: broke in ${loaded}`);
      printed.length = 0;
      const [, second] = (await runRules([task('fine'), task('crashes')], 1)) as { crash: string }[];
      const shared = /^loaded in (\d+)\n$/.exec(printed.join(''))?.[1];
      const alone = /^throws on a\.ts: broke in (\d+)$/.exec(second!.crash)?.[1];
      assert.ok(shared !== undefined && alone !== undefined && shared !== alone, `printed ${printed.join('')}, crashed ${second!.crash}`);
    });
  } finally {
    process.stderr.write = write;
  }
});

test('test 1404: asked for memory by the thread that watches, the rules of a run go on one at a time, each in a runner that ends with it, and every rule still gives its findings once', async () => {
  const buffer = progressBuffer();
  record.attach(buffer);
  const slow = "let calls = 0;\nexport async function check({ files: [file] }) { await file.uses(); return [{ message: `${process.pid} ${++calls} ${file.path}` }]; }\n";
  const ids = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];
  await withRules(Object.fromEntries(ids.map((id) => [`${id}.mjs`, slow])), async (_root, task) => {
    // The first three rules stay in their first call until the test has asked for the memory.
    const held = Promise.withResolvers<void>();
    const reached = new Set<string>();
    const serveOf = (id: string) => async () => {
      reached.add(id);
      await held.promise;
      return { uses: [], skipped: null } as never;
    };
    const running = runRules(ids.map((id) => task(id, { files: ['a.ts', 'b.ts'], serve: serveOf(id) })), 3);
    assert.ok(await looked(() => reached.size === 3, 30_000), `${reached.size} rules are being judged`);
    assert.equal(askPoolToEnd(buffer), 'asked');
    held.resolve();
    const outcomes = await running;
    const said = outcomes.map((outcome) => messages(outcome));
    assert.deepEqual(said.map((own) => own.map((message) => message.split(' ').slice(1).join(' '))), ids.map(() => ['1 a.ts', '2 b.ts']));
    assert.deepEqual(outcomes.map((outcome) => (outcome as any).findings.map((finding: any) => finding.rule)), ids.map((id) => [id, id]));
    const runners = said.map((own) => own[0]!.split(' ')[0]);
    assert.ok(new Set(runners.slice(3)).size === 3, `the rules that started after the ask ran in ${runners.slice(3).join(', ')}`);
    assert.equal(askPoolToEnd(buffer), 'none');
  });
});

type Sent = { kind: string };

// Every message the tool sends to a runner it starts while the body runs.
async function sentDuring(body: () => Promise<void>): Promise<Sent[]> {
  const sent: Sent[] = [];
  const watch = (message: unknown) => {
    const child = (message as { process: object }).process;
    let send: ((...args: unknown[]) => unknown) | undefined;
    Object.defineProperty(child, 'send', {
      configurable: true,
      get: () => send,
      set: (own: (...args: unknown[]) => unknown) => {
        send = (...args) => (sent.push(args[0] as Sent), own.apply(child, args));
      },
    });
  };
  channel('child_process').subscribe(watch);
  try {
    await body();
  } finally {
    channel('child_process').unsubscribe(watch);
  }
  return sent;
}

test('test 1654: a runner gets the paths of the types once, and every rule in it finds them there', async () => {
  const names = "export function check({ files: [file], repo }) { return [{ message: `${process.pid} ${repo.filesOf('source').join(' ')} ${file.lines.join('|')}` }]; }\n";
  await withRules({ 'one.mjs': names, 'two.mjs': names, 'three.mjs': names }, async (_root, task) => {
    let said: string[][] = [];
    const sent = await sentDuring(async () => {
      said = (await runRules([task('one'), task('two'), task('three', { files: ['a.ts', 'b.ts'] })], 1)).map((outcome) => messages(outcome));
    });
    const pid = said[0]![0]!.split(' ')[0];
    const line = `${pid} a.ts b.ts x`;
    assert.deepEqual(said, [[line], [line], [line, line]]);
    assert.deepEqual(sent.map(({ kind }) => kind), ['types', 'load', 'call', 'finish', 'load', 'call', 'finish', 'load', 'call', 'call', 'finish']);
  });
});
