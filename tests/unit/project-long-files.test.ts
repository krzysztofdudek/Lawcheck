import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { channel } from 'node:diagnostics_channel';
import { join } from 'node:path';
import type { Doors } from '../../dist/app/run.js';
import type { ProjectRun, RuleTask, ServingProject } from '../../dist/core/doors/rules.js';
import { HEAVY_BYTES } from '../../dist/core/report/limits.js';
import { MiB } from '../../dist/core/text/numbers.js';
import { inPortions, PORTION } from '../../dist/steps/running/portion/texts.js';
import { GIT_ENV, inTemp, newRepository } from '../acceptance/helpers.ts';
import { lawOf, rulePath, typeOf } from '../acceptance/old-findings-shared.ts';
import { turn } from '../harness/time.ts';
import { TEST_RULE_MS } from '../numbers.ts';
import { CHECK, FILES, onRepository, PROJECT, rule } from './project-bench.ts';
import { file, filesOf, HELD, noTree, record, rules, runRule, withRule, withThreeRules } from './runner-bench.ts';
import { inside } from './run-inside.ts';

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
              // The rule ends at once, and here it is seen to end only while its ask waits.
              isOver: () => waited > 0 && serving.isOver(),
              alone: async () => {
                waited++;
                await serving.alone();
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

test('test 2167: a rule that gives way while its runner starts sends it nothing when the runner is ready after all', async () => {
  await withRule('export const check = () => [];\n', async (root, ruleFile) => {
    const giveUp = new AbortController();
    const sent: unknown[] = [];
    let child: ChildProcess | null = null;
    // The runner starts first, and the guard of the processes after it.
    const onStart = (message: unknown) => void (child ??= (message as { process: ChildProcess }).process);
    channel('child_process').subscribe(onStart);
    try {
      const ended = runRule({ root, rule: 'r', ruleFile, files: [], filesOf, giveUp: giveUp.signal });
      child!.send = (told: unknown) => (sent.push(told), true);
      giveUp.abort();
      child!.emit('message', { kind: 'ready' });
      assert.ok('slow' in (await ended));
      assert.deepEqual(sent, []);
    } finally {
      channel('child_process').unsubscribe(onStart);
    }
  });
});

const isAlive = (pid: string | undefined): boolean => {
  try {
    return process.kill(Number(pid), 0);
  } catch {
    // No process has the number any more.
    return false;
  }
};

test('test 2495: rules that read only the text of a file over 1 MiB go through the runners of the files before and after it, and its step has its name', async () => {
  await withThreeRules(HELD, async ({ judgedBy, steps }) => {
    const before = await judgedBy('x');
    steps.splice(0);
    const long = await judgedBy('x'.repeat(MiB + 1));
    assert.deepEqual([...new Set(steps)], ['a.ts']);
    const after = await judgedBy('x');
    assert.equal(before.size, 3);
    assert.deepEqual([long, after], [before, before]);
  });
});

test('test 2496: when a rule asks for the tree or the uses of a file over 1 MiB, every runner but its own has ended before the file is parsed, and its own ends after the last rule', async () => {
  for (const what of ['tree', 'uses']) {
    await withThreeRules(`await file.${what}(); ${HELD}`, async ({ judgedBy }) => {
      const before = await judgedBy('x', noTree);
      const alive: number[] = [];
      const heavy = await judgedBy('x'.repeat(MiB + 1), async (asked, of) => {
        alive.push([...before].filter(isAlive).length);
        return noTree(asked, of);
      });
      assert.deepEqual([before.size, heavy.size, alive], [3, 1, [1, 1, 1]], what);
      assert.deepEqual([...before, ...heavy].filter(isAlive), [], what);
    });
  }
});

test('test 2497: a run that comes near its memory at a file over 1 MiB ends every runner, and each rule judges the file again, alone in a new one', async () => {
  await withThreeRules(HELD, async ({ judgedBy, steps }) => {
    const before = await judgedBy('x');
    let release: (() => Promise<void>) | null = null;
    mock.method(record, 'holding', (given: () => Promise<void>) => {
      release = given;
      return () => undefined;
    });
    const given: Promise<void>[] = [];
    const alive: number[] = [];
    const told: string[] = [];
    mock.method(record, 'step', (what: string, name = '') => {
      told.push(`${what}|${name}`);
      alive.push([...before].filter(isAlive).length);
      if (told.length === 3) given.push(release!());
    });
    const long = await judgedBy('x'.repeat(MiB + 1));
    await Promise.all(given);
    const step = (id: string) => `judging the files for the script rule ${id}|a.ts`;
    assert.deepEqual([before.size, long.size, given.length, steps.length > 0], [3, 3, 1, true]);
    assert.deepEqual(told.slice(3).sort(), ['one', 'two', 'three'].map(step).sort());
    assert.deepEqual(alive.slice(3), [0, 0, 0]);
  });
});

test('test 2502: a rule still at work on a file over 1 MiB when the rules beside it have ended runs again as well once the run comes near its memory, so the step has its name', async () => {
  await inTemp(async (dir) => {
    const wait = "export async function check({ files: [file] }) { if (file.text.length > 1) await new Promise((done) => setTimeout(done, 1000)); return []; }\n";
    const ruleAt = (id: string) => `.lawcheck/rules/${id}.mjs`;
    const root = newRepository(dir, { [ruleAt('costly')]: wait, [ruleAt('quick')]: 'export function check() { return []; }\n' });
    const runners = rules.open(2);
    const judge = (text: string, last: () => void) => {
      const task = (id: string) => ({ run: { root, rule: id, ruleFile: join(root, ruleAt(id)), files: [{ ...file('a.ts', []), text }], filesOf } });
      const notStarted = () => {
        last();
        return { findings: [] };
      };
      return runners.judge([task('costly'), task('quick'), { ...task('quick'), notStarted }]);
    };
    let release: (() => Promise<void>) | null = null;
    mock.method(record, 'holding', (given: () => Promise<void>) => {
      release = given;
      return () => undefined;
    });
    const told: string[] = [];
    mock.method(record, 'step', (what: string, name = '') => void told.push(`${what}|${name}`));
    try {
      await judge('x', () => undefined);
      told.length = 0;
      await judge('x'.repeat(MiB + 1), () => void turn().then(() => release!()));
      const step = (id: string) => `judging the files for the script rule ${id}|a.ts`;
      assert.deepEqual([told.slice(0, 2).sort(), told.slice(2)], [[step('costly'), step('quick')], [step('costly')]]);
    } finally {
      mock.restoreAll();
      await runners.close();
    }
  });
});

test('test 2498: a rule that takes too long on one of several files over 1 MiB is stopped with the name of that file', async () => {
  await inTemp(async (dir) => {
    const root = newRepository(dir, { '.lawcheck/rules/slow.mjs': "export function check({ files: [file] }) { for (; file.path === 'c.txt';) file.lines.map((line) => line); return []; }\n" });
    const files = ['a.txt', 'b.txt', 'c.txt', 'd.txt'].map((path) => ({ ...file(path, []), text: 'x'.repeat(MiB + 1) }));
    const runners = rules.open(3);
    try {
      const outcomes = await runners.judge([{ run: { root, rule: 'slow', ruleFile: join(root, '.lawcheck/rules/slow.mjs'), files, filesOf, timeoutMs: TEST_RULE_MS } }]);
      assert.deepEqual(outcomes, [{ crash: `passes ${TEST_RULE_MS / 1000} seconds on c.txt` }]);
    } finally {
      await runners.close();
    }
  });
});

test('test 2499: a file over 1 MiB is a portion of its own, in the order of the files', async () => {
  const sizes = [1, MiB, MiB + 1, 3 * MiB, 5 * MiB, 9, MiB + 1, 9 * MiB, MiB, 7 * MiB, 2];
  const read = (path: string) => Buffer.alloc(sizes[Number(path)]!);
  const files = sizes.map((_, at) => ({ path: String(at), type: null, rules: [] }));
  for (const sizeOf of [undefined, (path: string) => sizes[Number(path)]!]) {
    const told: string[] = [];
    const source = { read: Object.assign((path: string) => read(path), { startsBinary: () => false, ...(sizeOf === undefined ? {} : { sizeOf }) }), letGo: () => undefined };
    await inPortions({ record: { step: () => undefined }, source }, files, (portion) => void told.push(portion.map(({ path }) => path).join(' ')));
    assert.deepEqual(told, ['0 1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
  }
});

test('test 2501: the rules that judge a long text at once are so few that the copies of its lines the command sends them take at most half of what the run may hold', async () => {
  await withThreeRules(HELD, async ({ judgedBy }) => {
    const chars = MiB + 1;
    const judgedAt = async (copies: number) => {
      const bound = copies * 2 * 48 * chars;
      mock.method(record, 'memory', () => ({ bound, allowed: bound }));
      return (await judgedBy('x'.repeat(chars))).size;
    };
    assert.deepEqual([await judgedAt(2), await judgedAt(0.5)], [2, 1]);
  });
});

test('test 2500: a check of long files among short ones says the same as one that gives each file a portion of its own, and a type with a language gives a long file with no ending its tree', async () => {
  const long = `${'// a line of text\n'.repeat(65_000)}export const a = 1; // TODO\n`;
  const law = lawOf({ todo: '', trees: '' }, `${typeOf('text', 'text/**', ['todo'])}${typeOf('tool', 'tools/**', ['todo', 'trees'])}    language: typescript\n`);
  const files = {
    '.lawcheck/law.yaml': law,
    [rulePath('todo')]: rule("  return files[0].lines.flatMap((text, at) => (text.endsWith('TODO') ? [{ line: at + 1, message: 'a TODO' }] : []));"),
    [rulePath('trees')]: rule('  const { root } = await files[0].tree();\n  return [{ message: `${root.children.length} statements` }];'),
    ...Object.fromEntries(Array.from({ length: 6 }, (_, at) => [`text/n${at}.txt`, at % 2 === 0 ? 'short TODO\n' : long])),
    'tools/run': long,
    'tools/small': 'export const b = 1; // TODO\n',
  };
  await onRepository(files, async (repo) => {
    const answerAt = async (bytes: number) => {
      const shipped = PORTION.bytes;
      PORTION.bytes = bytes;
      try {
        return (await inside(repo, ['check', '--full', '--base', 'main', '--json'], GIT_ENV)).stdout;
      } finally {
        PORTION.bytes = shipped;
      }
    };
    const answer = await answerAt(PORTION.bytes);
    const found = (JSON.parse(answer) as { findings: { file: string; code: string; message: string }[] }).findings;
    const todos = Array.from({ length: 6 }, (_, at) => `text/n${at}.txt todo a TODO`);
    assert.deepEqual(found.map(({ file, code, message }) => `${file} ${code} ${message}`), [...todos, 'tools/run trees 65002 statements', 'tools/run todo a TODO', 'tools/small trees 2 statements', 'tools/small todo a TODO']);
    assert.equal(await answerAt(1), answer);
  });
});
