import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fork } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { RUNNER } from '../../dist/adapters/own-files/package.js';
import { file, filesOf, runRule, serving, withRule } from './runner-bench.ts';

test('check-slice §3: the runner makes one call per file, in order, and passes repo.filesOf', async () => {
  await withRule(
    "export function check({ files, repo }) { return [{ message: files.length + ' ' + files[0].path + ' ' + files[0].type + ' ' + repo.filesOf('source').join(',') }]; }\n",
    async (root, ruleFile) => {
      const outcome = await runRule({ root, rule: 'r', ruleFile, files: [file('a.ts', ['x']), file('b.ts', ['y'])], filesOf });
      assert.deepEqual(outcome, {
        findings: [
          { rule: 'r', file: 'a.ts', message: '1 a.ts source a.ts,b.ts' },
          { rule: 'r', file: 'b.ts', message: '1 b.ts source a.ts,b.ts' },
        ],
      });
    },
  );
});

test('check-slice §3: a call past the time limit crashes the rule', async () => {
  await withRule('export function check() { while (true) {} }\n', async (root, ruleFile) => {
    const outcome = await runRule({ root, rule: 'r', ruleFile, files: [file('a.ts', ['x'])], filesOf, timeoutMs: 1000 });
    assert.deepEqual(outcome, { crash: 'passes 1 seconds on a.ts' });
  });
});

test('check-slice §3: a load past the time limit crashes the rule', async () => {
  await withRule('await new Promise(() => {});\nexport function check() { return []; }\n', async (root, ruleFile) => {
    const outcome = await runRule({ root, rule: 'r', ruleFile, files: [file('a.ts', ['x'])], filesOf, timeoutMs: 1000 });
    assert.deepEqual(outcome, { crash: 'passes 1 seconds in its load' });
  });
});

test('check-slice §3: a module that does not load', async () => {
  await withRule("import './missing.mjs';\nexport function check() { return []; }\n", async (root, ruleFile) => {
    const outcome = await runRule({ root, rule: 'r', ruleFile, files: [file('a.ts', ['x'])], filesOf });
    assert.ok('crash' in outcome && outcome.crash.startsWith('fails to load: '), JSON.stringify(outcome));
  });
});

test('check-slice §3: process.env is empty in a rule, and an unknown type throws', async () => {
  await withRule(
    "export function check() { return [{ message: Object.keys(process.env).length + '' }]; }\n",
    async (root, ruleFile) => {
      const outcome = await runRule({ root, rule: 'r', ruleFile, files: [file('a.ts', ['x'])], filesOf });
      assert.deepEqual(outcome, { findings: [{ rule: 'r', file: 'a.ts', message: '0' }] });
    },
  );
  await withRule("export function check({ repo }) { return repo.filesOf('nope'); }\n", async (root, ruleFile) => {
    const outcome = await runRule({ root, rule: 'r', ruleFile, files: [file('a.ts', ['x'])], filesOf });
    assert.deepEqual(outcome, { crash: "throws on a.ts: unknown type 'nope'" });
  });
});

test('check-slice §3: the time limit holds for the load and for each call, not for the rule as a whole', async () => {
  await withRule(
    'const wait = () => new Promise((done) => setTimeout(done, 700));\nawait wait();\nexport async function check({ files }) { await wait(); return [{ message: files[0].path }]; }\n',
    async (root, ruleFile) => {
      const files = [file('a.ts', ['x']), file('b.ts', ['y']), file('c.ts', ['z'])];
      const outcome = await runRule({ root, rule: 'r', ruleFile, files, filesOf, timeoutMs: 1000 });
      assert.deepEqual(outcome, {
        findings: [
          { rule: 'r', file: 'a.ts', message: 'a.ts' },
          { rule: 'r', file: 'b.ts', message: 'b.ts' },
          { rule: 'r', file: 'c.ts', message: 'c.ts' },
        ],
      });
    },
  );
});

const FLAT = { language: 'typescript', tree: { types: ['program', 'identifier'], fields: ['name'], nodes: Int32Array.of(-1, 0, -1, 1, 0, 2, 1, 0, 0, 1, 0, 1, 0, 1, 1, 0) }, absent: null };

test('test 773: a rule that does not ask for the tree or the uses makes the tool read neither', async () => {
  await withRule("export function check({ files }) { return [{ message: typeof files[0].tree + ' ' + typeof files[0].uses }]; }\n", async (root, ruleFile) => {
    const { asked, serve } = serving(() => FLAT);
    const outcome = await runRule({ root, rule: 'r', ruleFile, files: [file('a.ts', ['x']), file('b.ts', ['y'])], filesOf, serve });
    assert.deepEqual(outcome, { findings: [{ rule: 'r', file: 'a.ts', message: 'function function' }, { rule: 'r', file: 'b.ts', message: 'function function' }] });
    assert.deepEqual(asked, []);
  });
});

test('test 773: tree() and uses() ask the tool once per call, for the file of that call, and a tree arrives as nested nodes', async () => {
  await withRule(
    'export async function check({ files: [file] }) {\n  const [one, two, uses] = await Promise.all([file.tree(), file.tree(), file.uses()]);\n  return [{ message: (one === two) + " " + JSON.stringify(one) + " " + JSON.stringify(uses) }];\n}\n',
    async (root, ruleFile) => {
      const { asked, serve } = serving((what) => (what === 'tree' ? FLAT : { uses: [], absent: null }));
      const outcome = await runRule({ root, rule: 'r', ruleFile, files: [file('a.ts', ['x']), file('b.ts', ['y'])], filesOf, serve });
      const tree = { language: 'typescript', root: { type: 'program', named: true, field: null, start: 0, end: 2, line: 1, column: 0, children: [{ type: 'identifier', named: true, field: 'name', start: 0, end: 1, line: 1, column: 0, children: [] }] }, absent: null };
      const message = `true ${JSON.stringify(tree)} {"uses":[],"absent":null}`;
      assert.deepEqual(outcome, { findings: [{ rule: 'r', file: 'a.ts', message }, { rule: 'r', file: 'b.ts', message }] });
      assert.deepEqual(asked, ['tree a.ts', 'uses a.ts', 'tree b.ts', 'uses b.ts']);
    },
  );
});

test('test 773: the time the tool takes to read what a rule asks for does not count toward the time of the call', async () => {
  await withRule('export async function check({ files: [file] }) { const tree = await file.tree(); return [{ message: tree.absent }]; }\n', async (root, ruleFile) => {
    const { serve } = serving(() => ({ language: null, tree: null, absent: 'no-reader' }), 1500);
    const outcome = await runRule({ root, rule: 'r', ruleFile, files: [file('a.ts', ['x'])], filesOf, timeoutMs: 1000, serve });
    assert.deepEqual(outcome, { findings: [{ rule: 'r', file: 'a.ts', message: 'no-reader' }] });
  });
});

test("R-123: a call of one rule does not pass its time limit while the tool, busy reading for another rule, cannot take that call's ask", async () => {
  await withRule("export async function check({ files: [file] }) { await file.uses(); return [{ message: 'one' }]; }\n", async (root, oneFile) => {
    const otherFile = join(root, '.lawcheck/rules/other.mjs');
    writeFileSync(otherFile, "export async function check({ files: [file] }) { await file.tree(); await new Promise((done) => setTimeout(done, 200)); await file.uses(); return [{ message: 'other' }]; }\n");
    let answered = false;
    const uses = { uses: [], absent: null } as never;
    const blocking = async () => {
      const turn = () => new Promise((done) => setImmediate(done));
      while (!answered) await turn();
      for (const until = Date.now() + 50; Date.now() < until; ) await turn();
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);
      return uses;
    };
    const other = async (what: 'tree' | 'uses') => {
      if (what === 'uses') return uses;
      answered = true;
      return FLAT as never;
    };
    const [one, two] = await Promise.all([
      runRule({ root, rule: 'one', ruleFile: oneFile, files: [file('a.ts', ['x'])], filesOf, timeoutMs: 1000, serve: blocking }),
      runRule({ root, rule: 'other', ruleFile: otherFile, files: [file('b.ts', ['y'])], filesOf, timeoutMs: 1000, serve: other }),
    ]);
    assert.deepEqual([one, two], [{ findings: [{ rule: 'one', file: 'a.ts', message: 'one' }] }, { findings: [{ rule: 'other', file: 'b.ts', message: 'other' }] }]);
  });
});

test('test 773: a file kept from an earlier call answers tree() with an error, and the tool is not asked', async () => {
  await withRule(
    'let last = null;\nexport async function check({ files: [file] }) {\n  const before = last;\n  last = file;\n  if (before === null) return [];\n  try { await before.tree(); return []; } catch (error) { return [{ message: error.message }]; }\n}\n',
    async (root, ruleFile) => {
      const { asked, serve } = serving(() => FLAT);
      const outcome = await runRule({ root, rule: 'r', ruleFile, files: [file('a.ts', ['x']), file('b.ts', ['y'])], filesOf, serve });
      assert.deepEqual(outcome, { findings: [{ rule: 'r', file: 'b.ts', message: 'tree() was called after its call of check ended' }] });
      assert.deepEqual(asked, []);
    },
  );
});

test("R-119: a rule that asks the tool again through the channel for what its call already asked crashes as that rule, and the tool reads once", async () => {
  await withRule(
    "export async function check({ files: [file] }) {\n  await file.tree();\n  process._send({ kind: 'ask', id: -1, what: 'tree' }, undefined, {}, () => {});\n  return new Promise(() => {});\n}\n",
    async (root, ruleFile) => {
      const { asked, serve } = serving(() => FLAT);
      const outcome = await runRule({ root, rule: 'r', ruleFile, files: [file('a.ts', ['x'])], filesOf, timeoutMs: 5000, serve });
      assert.deepEqual(outcome, { crash: "writes to the runner's channel on a.ts" });
      assert.deepEqual(asked, ['tree a.ts']);
    },
  );
});

test('S2-6: an immediate that the runner still has pending when the first message arrives does not hide the background failure of a rule', async () => {
  await withRule(
    "export function check() { setTimeout(() => { const until = Date.now() + 100; const again = () => { if (Date.now() < until) setImmediate(again); else throw new Error('later'); }; again(); }, 200); return []; }\n",
    async (root, ruleFile) => {
      const pending = join(root, 'pending.mjs');
      writeFileSync(pending, "let spin = true;\nconst again = () => { if (spin) setImmediate(again); };\nagain();\nprocess.once('message', () => { spin = false; });\n");
      const child = fork(RUNNER, [], { execArgv: ['--import', pathToFileURL(pending).href], env: {}, cwd: root, serialization: 'advanced', stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
      const exited = new Promise<void>((done) => child.once('exit', () => done()));
      try {
        const queue: unknown[] = [];
        let wake = () => {};
        child.on('message', (message) => {
          queue.push(message);
          wake();
        });
        const next = async () => {
          while (queue.length === 0) await new Promise<void>((done) => (wake = done));
          return queue.shift() as { kind: string };
        };
        assert.equal((await next()).kind, 'ready');
        child.send({ kind: 'load', file: ruleFile, filesOf: new Map(), limits: { messageChars: 4096, findings: 200_000, chars: 16 * 1024 * 1024 } });
        assert.equal((await next()).kind, 'loaded');
        child.send({ kind: 'call', file: { path: 'a.ts', type: null, text: 'x\n', lines: ['x'] } });
        assert.equal((await next()).kind, 'result');
        child.send({ kind: 'finish' });
        assert.deepEqual(await next(), { kind: 'background', message: 'later', load: false });
      } finally {
        child.kill('SIGKILL');
        // Windows ends a killed process a moment after the kill and keeps its working folder until then, so the folder is removed once the runner has ended.
        await exited;
      }
    },
  );
});

const BELOW = new Map([['source', ['a.ts', 'b.ts']], ['library', ['a.ts']], ['command', []]]);

const HAS = "const has = (file) => ['source', 'library', 'command'].filter((id) => file.is(id)).join(',');\n";

test('test 1850: file.is is true for the type of the file and each type above it, false for a file of no type, and an unknown id throws', async () => {
  await withRule(`${HAS}export function check({ files: [file] }) { return [{ message: has(file) || 'none' }]; }\n`, async (root, ruleFile) => {
    const outcome = await runRule({ root, rule: 'r', ruleFile, files: [file('a.ts', ['x']), file('b.ts', ['y']), file('c.ts', ['z'])], filesOf: BELOW });
    assert.deepEqual(outcome, {
      findings: [
        { rule: 'r', file: 'a.ts', message: 'source,library' },
        { rule: 'r', file: 'b.ts', message: 'source' },
        { rule: 'r', file: 'c.ts', message: 'none' },
      ],
    });
  });
  await withRule("export function check({ files: [file] }) { return file.is('nope') ? [] : []; }\n", async (root, ruleFile) => {
    const outcome = await runRule({ root, rule: 'r', ruleFile, files: [file('a.ts', ['x'])], filesOf: BELOW });
    assert.deepEqual(outcome, { crash: "throws on a.ts: unknown type 'nope'" });
  });
});

test('test 1851: the file a companion gets has is(), and tree() on a file it kept names the call of companion', async () => {
  await withRule(
    `${HAS}let last = null;\nexport async function companion({ file }) {\n  const before = last;\n  last = file;\n  if (before === null) return [has(file)];\n  try { await before.tree(); return []; } catch (error) { return [error.message]; }\n}\n`,
    async (root, ruleFile) => {
      const { serve } = serving(() => null);
      const outcome = await runRule({ root, rule: 'r', ruleFile, files: [file('a.ts', ['x']), file('b.ts', ['y'])], filesOf: BELOW, serve, entry: 'companion' });
      assert.ok('paths' in outcome, JSON.stringify(outcome));
      assert.deepEqual([...outcome.paths!], [['a.ts', ['source,library']], ['b.ts', ['tree() was called after its call of companion ended']]]);
    },
  );
});

test("test 1852: a message that a rule forges on the runner's channel without what its kind holds crashes the rule", async () => {
  const forged = ["{ kind: 'too-long' }", "{ kind: 'too-many', count: 0, chars: 1e15 }", "{ kind: 'load-failed' }", "{ kind: 'background' }", "{ kind: 'too-many' }", "{ kind: 'too-many', count: 1, chars: 'x' }", "{ kind: 'threw' }", "{ kind: 'uncloneable', message: 7 }"];
  for (const message of forged) {
    await withRule(
      `export function check() {\n  process._send(${message}, undefined, {}, () => {});\n  return new Promise(() => {});\n}\n`,
      async (root, ruleFile) => {
        const outcome = await runRule({ root, rule: 'r', ruleFile, files: [file('a.ts', ['x'])], filesOf, timeoutMs: 5000 });
        assert.deepEqual(outcome, { crash: "writes to the runner's channel on a.ts" }, message);
      },
    );
  }
});

test('test 1857: a long message that a rule writes past its runner crashes the rule before a number is written into it', async () => {
  await withRule(
    "export function check() {\n  process._send({ kind: 'result', value: [{ message: '{amount}'.repeat(2_000_000), amount: 1e308 }] }, undefined, {}, () => {});\n  return new Promise(() => {});\n}\n",
    async (root, ruleFile) => {
      const outcome = await runRule({ root, rule: 'r', ruleFile, files: [file('a.ts', ['x'])], filesOf, timeoutMs: 5000 });
      assert.deepEqual(outcome, { crash: 'returns a message of 16,000,000 characters, and a message holds at most 4,096, for a.ts' });
    },
  );
});
