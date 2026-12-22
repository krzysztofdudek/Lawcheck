import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname } from 'node:path';
import { atOnce, inTemp } from '../acceptance/helpers.ts';
import { binWithLawcheck, hookEnv, NODE_DIR, runHook, SHAPES, STARTS, WINDOWS } from './shapes.ts';

const where = (program: string) =>
  WINDOWS ? execFileSync('where.exe', [program], { encoding: 'utf8' }).split(/\r?\n/)[0]!.trim() : execFileSync('sh', ['-c', `command -v ${program}`], { encoding: 'utf8' }).trim();
const GIT_DIR = dirname(where('git'));

const PRIMER_START = "Lawcheck checks this repository's code against its law";

// Each shape and start runs the hook in processes of its own, and one after another they were most of the time of these tests on a loaded machine.
const SHAPES_AT_ONCE = 5;

async function inEveryShape(body: (cwd: string, env: NodeJS.ProcessEnv) => Promise<void>): Promise<string[]> {
  const places = SHAPES.flatMap((shape) => STARTS.map((start) => ({ shape, start })));
  const found = await atOnce(places, SHAPES_AT_ONCE, ({ shape, start }) => `${shape.name}, ${start.name}`, ({ shape, start }) =>
    inTemp(async (dir) => {
      const cwd = start.cwd(shape.make(dir, {}));
      try {
        await body(cwd, hookEnv(dir, [binWithLawcheck(dir), GIT_DIR, NODE_DIR]));
        return [];
      } catch (error) {
        return [`${shape.name}, ${start.name}: ${(error as Error).message}`];
      }
    }),
  );
  return found.flat();
}

test('I-shape-2: the session start gives the primer in every repository shape', async () => {
  const problems = await inEveryShape(async (cwd, env) => {
    const started = await runHook('session-start', { session_id: 's1', cwd, hook_event_name: 'SessionStart', source: 'startup' }, env);
    assert.equal(started.code, 0, started.stderr);
    const text = (started.json as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext;
    assert.ok(text.startsWith(PRIMER_START), text);
  });
  assert.deepEqual(problems, []);
});
