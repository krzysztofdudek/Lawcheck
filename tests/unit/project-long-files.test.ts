import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { channel } from 'node:diagnostics_channel';
import type { Doors } from '../../dist/app/run.js';
import type { ProjectRun, RuleTask, ServingProject } from '../../dist/core/doors/rules.js';
import { HEAVY_BYTES } from '../../dist/core/report/limits.js';
import { GIT_ENV } from '../acceptance/helpers.ts';
import { lawOf, rulePath, typeOf } from '../acceptance/old-findings-shared.ts';
import { turn } from '../harness/time.ts';
import { CHECK, FILES, onRepository, PROJECT, rule } from './project-bench.ts';
import { filesOf, runRule, withRule } from './runner-bench.ts';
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
