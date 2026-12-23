import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import { join } from 'node:path';
import type { Doors } from '../../dist/app/run.js';
import type { ProjectAnswer, ProjectRun, RuleOutcome, RuleTask, ServingProject } from '../../dist/core/doors/rules.js';
import { Stop } from '../../dist/core/report/errors.js';
import { HEAVY_BYTES } from '../../dist/core/report/limits.js';
import { PORTION } from '../../dist/steps/running/portion/texts.js';
import { git, GIT_ENV, inTemp, newRepository } from '../acceptance/helpers.ts';
import { lawOf, rulePath, typeOf, word } from '../acceptance/old-findings-shared.ts';
import type { Files } from '../acceptance/old-findings-shared.ts';
import { jsonProblem } from '../harness/invariants.ts';
import { lateBy, turn } from '../harness/time.ts';
import { TEST_RULE_MS } from '../numbers.ts';
import { filesOf, runRule, withRule } from './runner-bench.ts';
import { inside } from './run-inside.ts';

const CHECK = ['check', '--base', 'main'];
const MiB = 1024 * 1024;
const PROJECT = '    scope: project\n';
const law = (more = '') => lawOf({ whole: PROJECT }, `${typeOf('code', 'src/**', [])}${more}`);

const PATHS = ['a.ts', 'b.ts', 'c.md'];
const LIST = { paths: PATHS, ids: ['source'], typeAt: Int32Array.from([0, 0, -1]) };

type Served = (what: string, path: string) => ProjectAnswer | Promise<ProjectAnswer>;

const servedAtOnce = (served: Served): ProjectRun['serve'] => async (what, at, { reading, deliver }) => deliver(await reading(async () => served(what, PATHS[at]!)), { path: PATHS[at]!, chars: 0 });

function project(source: string, served: Served, timeoutMs?: number, serve = servedAtOnce(served)): Promise<RuleOutcome> {
  let outcome: Promise<RuleOutcome> | undefined;
  return withRule(source, async (root, ruleFile) => {
    const run = { list: LIST, isListed: (path: string) => PATHS.includes(path), serve };
    outcome = runRule({ root, rule: 'r', ruleFile, files: [], filesOf, project: run, ...(timeoutMs === undefined ? {} : { timeoutMs }) });
    await outcome;
  }).then(() => outcome!);
}

const text = (of: string): ProjectAnswer => ({ text: of, absent: null });
const says = (outcome: RuleOutcome) => ('findings' in outcome ? outcome.findings.map(({ message }) => message) : outcome);
const rule = (body: string) => `export async function check({ files, repo }) {\n${body}\n}\n`;

test('test 2176: such a rule gets every file with its type or null, and takes read, is, tree and uses out of a file as it likes', async () => {
  const source = rule(`
  const [{ read, is }, , last] = files;
  const { text, lines, absent } = await read();
  const none = await last.read();
  return [files.map(({ path, type }) => path + ' ' + type).join(), Object.keys(files[0]).join(), is('source'), last.is('source'), text.length, lines.join('|'), absent, none.text, none.lines, none.absent, repo.filesOf('source').join()].map((said) => ({ message: String(said) + '.' }));`);
  const outcome = await project(source, (_what, path) => (path === 'c.md' ? { text: null, absent: 'binary' } : text('one\r\ntwo\n')));
  assert.deepEqual(says(outcome), ['a.ts source,b.ts source,c.md null.', 'path,type.', 'true.', 'false.', '9.', 'one|two.', 'null.', 'null.', 'null.', 'binary.', 'a.ts,b.ts.']);
});

test('test 2188: two asks for one text at once share an answer, a later one asks again, and a file kept past its call answers with an error', async () => {
  const asked: string[] = [];
  const twice = await project(rule('  const [a] = files;\n  const both = [a.read(), a.read()];\n  const same = both[0] === both[1];\n  await Promise.all(both);\n  await a.read();\n  return [{ message: String(same) }];'), (what, path) => (asked.push(`${what} ${path}`), text('x')));
  assert.deepEqual([says(twice), asked], [['true'], ['read a.ts', 'read a.ts']]);
  const late = await project("let kept;\nexport function check({ files }) { kept = files[0]; setTimeout(() => kept.read().catch((e) => { throw e; }), 5); return []; }\n", () => text('x'));
  assert.deepEqual(late, { crash: 'fails in the background: read() was called after its call of check ended' });
});

test('test 2181: the one call has a limit of its own, and the time its reads take does not count', async () => {
  const slow = () => lateBy(TEST_RULE_MS / 2).then((): ProjectAnswer => text('x'));
  assert.deepEqual(says(await project(rule("  for (const file of files) await file.read();\n  return [{ message: 'read' }];"), slow, TEST_RULE_MS)), ['read']);
  assert.deepEqual(await project(rule('  while (true) {}'), slow, TEST_RULE_MS), { crash: `passes ${TEST_RULE_MS / 1000} seconds on the whole project` });
});

test('test 2218: the time such a rule waits for its turn does not count, and a place past the end of the list is a write of the rule itself', async () => {
  const waits: ProjectRun['serve'] = async (_what, _at, { reading, deliver }) => {
    await lateBy(TEST_RULE_MS + 500);
    await deliver(await reading(async () => text('x')), { path: 'a.ts', chars: 1 });
  };
  const asks = rule("  await files[0].read();\n  return [{ message: 'read' }];");
  assert.deepEqual(says(await project(asks, () => text('x'), TEST_RULE_MS, waits)), ['read']);
  const forged = rule("  process._send({ kind: 'ask', id: 9, what: 'read', at: files.length }, undefined, {}, () => {});\n  return new Promise(() => {});");
  assert.deepEqual(await project(forged, () => text('x'), 5000), { crash: "writes to the runner's channel on the whole project" });
});

test('test 2189: a list of findings past its limit is counted and never crosses whole', async () => {
  const outcome = await project(rule("  return Array.from({ length: 200_001 }, () => ({ message: 'x' }));"), () => text('x'));
  assert.deepEqual(outcome, { findings: [] });
});

test('test 2210: such a rule cannot replace what the files of a later rule in its runner answer', async () => {
  const outcome = await project(rule(`
  const shape = Object.getPrototypeOf(files[0]);
  const tries = [() => Object.defineProperty(shape, 'read', { value: 1 }), () => Object.defineProperty(shape, 'more', { value: 1 }), () => Object.setPrototypeOf(shape, {}), () => Object.defineProperty(shape.constructor, 'more', { value: 1 })];
  return tries.map((attempt) => { try { attempt(); return 'done'; } catch (error) { return error.name; } }).map((message) => ({ message }));`), () => text('x'));
  assert.deepEqual(says(outcome), ['TypeError', 'TypeError', 'TypeError', 'TypeError']);
});

// The disk of a run, which keeps the path of each whole read.
function counting(reads: string[]): (doors: Doors) => Partial<Doors> {
  return ({ disk }) => ({
    disk: {
      ...disk,
      onceReader: (root) => {
        const own = disk.onceReader(root);
        return Object.assign((path: string) => (reads.push(path), own(path)), { startsBinary: (path: string) => own.startsBinary(path) });
      },
    },
  });
}

async function onRepository(files: Files, body: (repo: string) => Promise<void>): Promise<void> {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, files);
    git(repo, 'checkout', '-q', '-b', 'work');
    await body(repo);
  });
}

const FILES: Files = { [`.lawcheck/law.yaml`]: law(), 'src/a.ts': "import './b.js';\n", 'src/b.ts': 'b\n', 'other/c.ts': "import '../src/a.js';\n", 'pic.png': 'P\0\n' };

test('test 2178: a rule that asks for no text makes the run read none, and one that asks for one makes it read that one', async () => {
  for (const [body, expected] of [['  return files.length > 5 ? [] : [{ message: String(files.length) }];', []], ["  await files.find(({ path }) => path === 'other/c.ts').read();\n  return [];", ['other/c.ts']]] as const) {
    await onRepository({ ...FILES, [rulePath('whole')]: rule(body) }, async (repo) => {
      const reads: string[] = [];
      const run = await inside(repo, CHECK, GIT_ENV, counting(reads));
      assert.deepEqual([run.stdout, reads], ['lawcheck: PASS  nothing changed against main\n', expected]);
    });
  }
});

test('test 2186: the files of such a rule hold the binary, the ignored and the untyped ones, and tree() and uses() answer for a file of no type', async () => {
  const body = `  const at = (path) => files.find((file) => file.path === path);
  const tree = await at('other/c.ts').tree();
  const { uses } = await at('other/c.ts').uses();
  const picture = await at('pic.png').read();
  const none = [await at('pic.png').tree(), await at('pic.png').uses()].map(({ absent }) => absent);
  return [{ message: [files.length, at('gen/d.ts').type, tree.language, uses.map(({ file, type }) => file + ' ' + type).join(), picture.absent, ...none].join(' | ') }];`;
  const ignoring = law().replace('types:', 'ignored: ["gen/**"]\ntypes:');
  await onRepository({ ...FILES, '.lawcheck/law.yaml': ignoring, 'gen/d.ts': 'd\n', [rulePath('whole')]: rule(body) }, async (repo) => {
    const { stdout } = await inside(repo, CHECK, GIT_ENV);
    assert.ok(stdout.includes('error[whole]  8 |  | typescript | src/a.ts code | binary | no-reader | no-reader\n'), stdout);
  });
});

test('test 2187: rules about the whole project ask at once and are answered one file at a time, and what they let go takes nothing from the portions', async () => {
  const law2 = lawOf({ whole: PROJECT, second: PROJECT, trees: '' }, typeOf('code', 'src/**', ['trees']));
  const asksAll = rule('  await Promise.all(files.flatMap((file) => [file.read(), file.tree(), file.uses()]));\n  return [];');
  const trees = "export async function check({ files: [file] }) {\n  const { root } = await file.tree();\n  return root === null ? [] : [{ message: 'has ' + root.children.length }];\n}\n";
  await onRepository({ ...FILES, '.lawcheck/law.yaml': law2, [rulePath('whole')]: asksAll, [rulePath('second')]: asksAll, [rulePath('trees')]: trees }, async (repo) => {
    let gone = 0;
    let open = 0;
    let most = 0;
    const watched = ({ rules, readers }: Doors): Partial<Doors> => ({
      readers: {
        ...readers,
        open: (files) => {
          const reader = readers.open(files);
          return { ...reader, letGo: () => (gone++, reader.letGo()) };
        },
      },
      rules: {
        ...rules,
        open: (limit) => {
          const runners = rules.open(limit);
          const watch = (project: ProjectRun): ProjectRun => ({
            ...project,
            serve: (what, at, serving) => project.serve(what, at, {
              ...serving,
              deliver: async (value, of) => {
                most = Math.max(most, ++open);
                await serving.deliver(value, of);
                open--;
              },
            }),
          });
          return { ...runners, judge: (tasks) => runners.judge(tasks.map((task) => (task.run.project === undefined ? task : { ...task, run: { ...task.run, project: watch(task.run.project) } }))) };
        },
      },
    });
    writeFileSync(join(repo, 'src/a.ts'), 'changed\n');
    const whole = await inside(repo, [...CHECK, '--full'], GIT_ENV, watched);
    assert.deepEqual([most, whole.code], [1, 0], whole.stdout);
    // Two rules ask three things of nine files, and the portions let go too.
    assert.ok(gone >= 2 * 3 * 9, `${gone} times`);
    assert.ok(whole.stdout.includes('src/b.ts  warning[trees]  has 1'), whole.stdout);
    const shipped = PORTION.bytes;
    PORTION.bytes = 1;
    try {
      assert.equal((await inside(repo, [...CHECK, '--full'], GIT_ENV)).stdout, whole.stdout);
    } finally {
      PORTION.bytes = shipped;
    }
  });
});

test('test 2216: the time the rules of a run share holds for such a rule too', async () => {
  const both = { '.lawcheck/law.yaml': lawOf({ whole: PROJECT, each: '' }, typeOf('code', 'src/**', ['each'])), [rulePath('each')]: word('foo') };
  await onRepository({ ...FILES, ...both, [rulePath('whole')]: rule('  await new Promise((done) => setTimeout(done, 20_000));\n  return [];') }, async (repo) => {
    writeFileSync(join(repo, 'src/a.ts'), 'changed\n');
    const short = ({ rules }: Doors): Partial<Doors> => ({ rules: { ...rules, rulesTime: () => ({ signal: AbortSignal.timeout(500), during: (work) => work() }) } });
    const run = await inside(repo, CHECK, GIT_ENV, short);
    assert.ok(run.stdout.includes('error[rules-too-slow]  had not finished on the whole project'), run.stdout);
    assert.ok(run.stdout.includes(`${rulePath('each')}  error[rules-too-slow]  had not started`), run.stdout);
    assert.ok(run.stdout.endsWith('\nnext: make the rule whole take less time, such as by reading fewer files, or ask the user to change its scope, then run lawcheck check\n'), run.stdout);
  });
});

test('test 2217: harness-3 lets only a rule about the whole project give fewer runs than files', async () => {
  const both = { ...FILES, '.lawcheck/law.yaml': lawOf({ whole: PROJECT, 'no-foo': '' }, typeOf('code', 'src/**', ['no-foo'])), [rulePath('whole')]: rule("  return [{ file: 'src/a.ts', message: 'is odd' }];"), [rulePath('no-foo')]: word('foo'), 'src/c.ts': 'foo\n' };
  await onRepository(both, async (repo) => {
    const tried = async (id: string) => (await inside(repo, ['try', id, '--json'], GIT_ENV)).stdout;
    assert.equal(jsonProblem(await tried('whole'), 1).problem, null);
    const stdout = await tried('no-foo');
    assert.equal(jsonProblem(stdout, 1).problem, null);
    const document = JSON.parse(stdout);
    document.runs.shift();
    assert.match(String(jsonProblem(`${JSON.stringify(document, null, 2)}\n`, 1).problem), /files is 3/);
  });
});

const LONG = `// ${'x'.repeat(HEAVY_BYTES)}\n`;

test('test 2160: a long file such a rule asks for comes once the rules beside it have ended, and they run again after it', async () => {
  const both = lawOf({ whole: PROJECT, second: PROJECT }, typeOf('code', 'src/**', []));
  const asks = rule(`  const at = (path) => files.find((file) => file.path === path);
  await at('src/b.ts').read();
  return [{ message: String((await at('src/long.ts').read()).text.length) }];`);
  await onRepository({ ...FILES, 'src/long.ts': LONG, '.lawcheck/law.yaml': both, [rulePath('whole')]: asks, [rulePath('second')]: asks }, async (repo) => {
    const last = new Map<string, ServingProject>();
    const started = Promise.withResolvers<void>();
    const short: string[] = [];
    const alone: boolean[] = [];
    const watched = ({ rules }: Doors): Partial<Doors> => ({
      rules: {
        ...rules,
        open: () => {
          const runners = rules.open(2);
          const watch = (id: string, project: ProjectRun): ProjectRun => ({
            ...project,
            serve: async (what, at, serving) => {
              last.set(id, serving);
              const isLong = project.list.paths[at] === 'src/long.ts';
              if (!isLong && short.push(id) === 2) started.resolve();
              // Both rules run before either asks for the long file.
              if (!isLong) await started.promise;
              const deliver: ServingProject['deliver'] = (value, of) => {
                if (isLong) alone.push([...last].every(([other, { isOver }]) => other === id || isOver()));
                return serving.deliver(value, of);
              };
              return project.serve(what, at, { ...serving, deliver });
            },
          });
          const watching = (task: RuleTask): RuleTask => ({ ...task, run: { ...task.run, project: watch(task.run.rule, task.run.project!) } });
          return { ...runners, judge: (tasks) => runners.judge(tasks.map(watching)) };
        },
      },
    });
    const { code, stdout } = await inside(repo, CHECK, GIT_ENV, watched);
    assert.equal(code, 1, stdout);
    assert.deepEqual(['whole', 'second'].map((id) => stdout.includes(`error[${id}]  ${LONG.length}`)), [true, true], stdout);
    assert.deepEqual([alone, short.length], [[true, true], 3]);
  });
});

test('test 2280: such a rule that crashes in a runner another rule used, and runs again when a third one asks for a long file, gives way to it and is named', async () => {
  const at = (path: string) => `files.find((file) => file.path === '${path}').read()`;
  const law = lawOf({ first: PROJECT, long: PROJECT, broken: PROJECT }, typeOf('code', 'src/**', []));
  const rules = {
    [rulePath('first')]: rule(`  await ${at('src/a.ts')};\n  return [];`),
    [rulePath('long')]: rule(`  await ${at('src/b.ts')};\n  return (await ${at('src/long.ts')}).text.length > 9 ? [] : [{ message: 'short' }];`),
    [rulePath('broken')]: rule(`  await ${at('src/a.ts')};\n  await ${at('src/b.ts')};\n  throw new Error('mine');`),
  };
  await onRepository({ ...FILES, 'src/long.ts': LONG, '.lawcheck/law.yaml': law, ...rules }, async (repo) => {
    const [longStarted, brokenAgain, longAsked] = [Promise.withResolvers<void>(), Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    let brokenAsks = 0;
    let lastOfBroken: ServingProject | null = null;
    // first ends once long runs beside it, so broken takes its runner. long goes on once broken runs again, and broken asks once more after the ask for the long file.
    const held = async (id: string, path: string): Promise<void> => {
      if (id === 'first') await longStarted.promise;
      if (id === 'long' && path === 'src/b.ts') {
        longStarted.resolve();
        await brokenAgain.promise;
      }
      if (id === 'long' && path === 'src/long.ts') longAsked.resolve();
      if (id !== 'broken') return;
      brokenAsks++;
      if (brokenAsks === 3) brokenAgain.resolve();
      if (brokenAsks === 4) await longAsked.promise;
    };
    const watched = ({ rules: door }: Doors): Partial<Doors> => ({
      rules: {
        ...door,
        open: () => {
          const runners = door.open(2);
          const holding = (id: string, project: ProjectRun): ProjectRun => ({
            ...project,
            serve: async (what, place, serving) => {
              if (id === 'broken') lastOfBroken = serving;
              await held(id, project.list.paths[place]!);
              // A rule that does not give way here never gets its next turn to read, so the run would not end.
              const alone = () => {
                const others = serving.alone();
                if (!lastOfBroken!.isOver()) throw new Error('the rule that runs again does not give way');
                return others;
              };
              return project.serve(what, place, { ...serving, alone });
            },
          });
          return { ...runners, judge: (tasks) => runners.judge(tasks.map((task) => ({ ...task, run: { ...task.run, project: holding(task.run.rule, task.run.project!) } }))) };
        },
      },
    });
    const { code, stdout } = await inside(repo, CHECK, GIT_ENV, watched);
    assert.equal(code, 2, stdout);
    assert.deepEqual(stdout.match(/^\S+ {2}error\[.*$/gm), ['.lawcheck/rules/broken.mjs  error[rule-crashed]  throws on the whole project: mine'], stdout);
    assert.ok(brokenAsks >= 4, `broken asked ${brokenAsks} times`);
  });
});

test('test 2161: while such a rule holds a long file it asked for, the step has the name of that file, and of none after a short one', async () => {
  const asks = rule("  for (const path of ['src/long.ts', 'src/b.ts']) await files.find((file) => file.path === path).read();\n  return [];");
  await onRepository({ ...FILES, 'src/long.ts': LONG, [rulePath('whole')]: asks }, async (repo) => {
    const steps: string[] = [];
    const listening = ({ record }: Doors): Partial<Doors> => {
      mock.method(record, 'step', (what: string, file = '') => void steps.push(`${what}|${file}`));
      return {};
    };
    const { code, stdout } = await inside(repo, CHECK, GIT_ENV, listening);
    assert.equal(code, 0, stdout);
    const judging = 'judging the whole project for the project-wide rule whole|';
    assert.deepEqual(steps.filter((step) => step.startsWith(judging)), [judging, `${judging}src/long.ts`, judging]);
  });
});

test('test 2162: a text or a tree too large for the memory there is does not reach such a rule, and ends the run with the name of its file and the rule', async () => {
  const errorOf = async (what: 'read' | 'tree', value: ProjectAnswer, chars: number) => {
    mock.method(os, 'totalmem', () => 256 * MiB);
    mock.method(process, 'availableMemory', () => 100 * MiB);
    mock.method(os, 'freemem', () => 100 * MiB);
    syncBuiltinESMExports();
    try {
      const serve: ProjectRun['serve'] = async (_what, _at, { deliver }) => deliver(value, { path: 'a.ts', chars });
      await project(rule(`  await files[0].${what}();\n  return [];`), () => value, undefined, serve);
      return null;
    } catch (error) {
      assert.ok(error instanceof Stop, String(error));
      return error.errors.map(({ code, file, message, next }) => [code, file, message, next]);
    } finally {
      mock.restoreAll();
      syncBuiltinESMExports();
    }
  };
  const lines = 6_000_000;
  assert.deepEqual(await errorOf('read', text('\n'.repeat(lines)), lines), [[
    'memory-too-large',
    'a.ts',
    'the list of its 6,000,000 lines would pass the 128 MiB of memory the run may hold while judging the whole project for the project-wide rule r',
    'keep the rule r from reading a.ts, then run lawcheck check again',
  ]]);
  const tree = { types: ['a'], fields: [], nodes: new Int32Array(500_000 * 8) };
  const refused = [[
    'memory-too-large',
    'a.ts',
    'the 500,000 nodes of its syntax tree would take more memory than the system has left while reading the tree of a.ts for the project-wide rule r',
    'keep the rule r from calling tree() on a.ts, or free memory on this machine, then run lawcheck check again',
  ]];
  // macOS does not say what it has left, so nothing is refused there.
  assert.deepEqual(await errorOf('tree', { language: 'typescript', tree, absent: null }, 10), process.platform === 'darwin' ? null : refused);
});

test('test 2166: a rule that ends while its ask for a long file waits for the others has that file parsed for nobody', async () => {
  const both = lawOf({ whole: PROJECT, second: PROJECT }, typeOf('code', 'src/**', []));
  const asks = (after: string) => rule(`  const at = (path) => files.find((file) => file.path === path);\n  await at('src/b.ts').read();\n  ${after}`);
  const rules = { [rulePath('whole')]: asks("void at('src/long.ts').tree();\n  throw new Error('mine');"), [rulePath('second')]: asks('return [];') };
  await onRepository({ ...FILES, 'src/long.ts': LONG, '.lawcheck/law.yaml': both, ...rules }, async (repo) => {
    const parsed: string[] = [];
    let waited = 0;
    const watched = ({ rules: door, readers }: Doors): Partial<Doors> => ({
      readers: {
        ...readers,
        open: (files) => {
          const reader = readers.open(files);
          return { ...reader, serve: (given, asker) => (what, file) => (parsed.push(file.path), reader.serve(given, asker)(what, file)) };
        },
      },
      rules: {
        ...door,
        open: () => {
          const runners = door.open(2);
          const ending = (project: ProjectRun): ProjectRun => ({
            ...project,
            serve: (what, at, serving) => project.serve(what, at, {
              ...serving,
              alone: async () => {
                await serving.alone();
                waited++;
                while (!serving.isOver()) await turn();
              },
            }),
          });
          return { ...runners, judge: (tasks) => runners.judge(tasks.map((task) => ({ ...task, run: { ...task.run, project: ending(task.run.project!) } }))) };
        },
      },
    });
    const { code, stdout } = await inside(repo, CHECK, GIT_ENV, watched);
    assert.deepEqual([code, waited > 0, parsed], [2, true, []], stdout);
    assert.ok(stdout.includes('.lawcheck/rules/whole.mjs  error[rule-crashed]  throws on the whole project: mine'), stdout);
  });
});
