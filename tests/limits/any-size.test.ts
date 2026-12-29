import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, mkdirSync, openSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inTemp, newRepository, setRule, withSample, write } from '../acceptance/helpers.ts';
import { errorLines, LARGER, MiB, onAnyMachine, RAISED, run, sparse, textHead } from './support.ts';

const A = 'src/core/a.ts';

const TREE = "export async function check({ files: [file] }) { const { root, absent } = await file.tree(); return [{ message: root === null ? absent : `${root.type} ${root.children.length}` }]; }\n";
const TODO = "export function check({ files: [file] }) { return file.lines.flatMap((text, at) => (text.endsWith('TODO') ? [{ line: at + 1, message: 'a TODO' }] : [])); }\n";

function large(repo: string, path: string, parts: Iterable<string>): void {
  const full = join(repo, path);
  mkdirSync(dirname(full), { recursive: true });
  const fd = openSync(full, 'w');
  try {
    for (const part of parts) writeSync(fd, part);
  } finally {
    closeSync(fd);
  }
}

const CHECK = ['check', '--base', 'main'];

// The run as a container of 512 MiB would have it, so a small file reaches its limit, and a loaded machine reaches it long before the 30 seconds of a step.
function inContainer(dir: string): string[] {
  const hook = join(dir, 'container.mjs');
  writeFileSync(hook, `process.constrainedMemory = () => ${512 * MiB};\n`);
  return ['--import', pathToFileURL(hook).href];
}

test('test 1920: the files of a run may hold more text together than the run may hold memory for at once', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { '.lawcheck/law.yaml': 'lawcheck: 0.1.0\ntypes:\n  big:\n    paths: ["big/**"]\n' });
    for (let i = 1; i <= 120; i++) sparse(repo, `big/t${i}.ts`, textHead(''), 16 * MiB);
    const result = await run(repo, CHECK, { budget: 'LIMITS_RUN_MS' });
    assert.equal(result.stdout, 'lawcheck: PASS  120 changed files (against main)\n');
    assert.equal(result.code, 0);
  });
});

test('test 1921: a file of one line of 100 MB is judged', async () => {
  await withSample(async (s) => {
    setRule(s, 'no-console', TODO);
    large(s, A, ['x'.repeat(50e6), 'x'.repeat(50e6), 'TODO\n']);
    const line = await run(s, CHECK, { budget: 'LIMITS_RUN_MS' });
    assert.deepEqual([line.code, errorLines(line.stdout)], [1, [`${A}:1  error[no-console]  a TODO`]]);
  });
});

test('test 1925: a file of 100 MB of line ends ends the run with its name and the rule that was given it, before the list of its lines is made', async () => {
  await withSample(async (s) => {
    setRule(s, 'no-console', TODO);
    large(s, A, ['TODO', '\n'.repeat(50e6), '\n'.repeat(50e6)]);
    const ends = await run(s, CHECK, { budget: 'LIMITS_RUN_MS' });
    assert.equal(
      onAnyMachine(ends.stdout),
      [
        'lawcheck: ERROR  1 error',
        '',
        `${A}  error[memory-too-large]  the list of its 100,000,000 lines would pass the 1536 MiB of memory the run may hold while judging the files for the script rule no-console`,
        '  why:  a run past its memory would be ended by the system',
        '',
        `next: ask the user to leave ${A} out of the types that list the rule no-console, or to ${RAISED}, then run lawcheck check again`,
        '',
      ].join('\n'),
    );
    assert.equal(ends.code, 2);
  });
});

test('test 1922: code nested 100,000 deep has its tree', async () => {
  await withSample(async (s) => {
    setRule(s, 'no-console', TREE);
    large(s, A, ['('.repeat(100_000), '1', ')'.repeat(100_000), ';\n']);
    const deep = await run(s, CHECK, { budget: 'LIMITS_RUN_MS' });
    assert.deepEqual([deep.code, errorLines(deep.stdout)], [1, [`${A}  error[no-console]  program 1`]]);
  });
});

test('test 1926: 10 MB of open brackets end the run with the name of the file and of the rule that asked for its tree', async () => {
  await withSample(async (s) => {
    setRule(s, 'no-console', TREE);
    large(s, A, ['('.repeat(10e6)]);
    const open = await run(s, CHECK, { budget: 'LIMITS_RUN_MS' });
    assert.deepEqual([open.code, errorLines(open.stdout)], [2, [`${A}  error[memory-too-large]  the run passed the 1536 MiB of memory it may hold while reading the tree of ${A} for the script rule no-console`]]);
    assert.ok(onAnyMachine(open.stdout).endsWith(`\nnext: keep the rule no-console from calling tree() on ${A}, or ask the user to leave ${A} out of the types that list the rule no-console, or to ${RAISED}, then run lawcheck check again\n`), open.stdout);
  });
});

test('test 1923: a file of many small statements over 8 MiB, which its own thread reads, ends the run with its name', async () => {
  await withSample(async (s, dir) => {
    setRule(s, 'no-console', TREE);
    large(s, A, ['a;'.repeat(4.3e6)]);
    const result = await run(s, CHECK, { node: inContainer(dir), budget: 'LIMITS_RUN_MS' });
    assert.deepEqual([result.code, errorLines(result.stdout)], [2, [`${A}  error[memory-too-large]  the run passed the 256 MiB of memory it may hold while reading the tree of ${A} for the script rule no-console`]]);
  });
});

test('test 1927: a file over 8 MiB that fits is judged, and so are the files after it', async () => {
  await withSample(async (s) => {
    setRule(s, 'no-console', TREE);
    write(s, 'src/core/b.ts', 'export const b = 1;\n');
    large(s, A, ['export const a = 1; // ', 'x'.repeat(9e6), '\n']);
    const passes = await run(s, CHECK, { budget: 'LIMITS_RUN_MS' });
    assert.deepEqual(errorLines(passes.stdout), [`${A}  error[no-console]  program 2`, 'src/core/b.ts  error[no-console]  program 1']);
  });
});

test('test 1924: explain --tree prints a leaf as large as its file by its start', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { '.lawcheck/law.yaml': 'lawcheck: 0.1.0\n' });
    large(repo, 'leaf.ts', ['// ', 'é'.repeat(10e6), '\n']);
    const leaf = await run(repo, ['explain', 'leaf.ts', '--tree'], { budget: 'LIMITS_RUN_MS' });
    assert.equal(leaf.stdout, `leaf.ts  typescript  2 nodes, 2 named\n  program  line 1\n    comment  line 1  "// ${'é'.repeat(37)}..."\nIn a rule: node.text is the text of a node, node.child('<field>') its child in that field, node.parent the node above it.\n`);
  });
});

test('test 1928: explain --tree --json of a file whose nodes do not fit says to take a smaller file', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { '.lawcheck/law.yaml': 'lawcheck: 0.1.0\n' });
    large(repo, 'many.ts', ['a;'.repeat(5e5)]);
    const many = await run(repo, ['explain', 'many.ts', '--tree', '--json'], { node: inContainer(dir), budget: 'LIMITS_RUN_MS' });
    assert.equal(many.code, 2, many.stdout.slice(0, 300));
    const { errors, next } = JSON.parse(many.stdout) as { errors: { code: string; file: string }[]; next: { text: string } };
    assert.deepEqual([errors.map(({ code, file }) => [code, file]), next.text], [[['memory-too-large', 'many.ts']], `take a smaller file of the same language, or ${LARGER}, then run lawcheck explain again`]);
  });
});

test('test 1929: the memory a container allows counts as the memory of the machine, in the limit of the run and in its message', async () => {
  await withSample(async (s, dir) => {
    setRule(s, 'no-console', TODO);
    // Too much for the container, and far from too much for a machine of its own.
    large(s, A, ['TODO', '\n'.repeat(20e6)]);
    const ends = await run(s, CHECK, { node: inContainer(dir), budget: 'LIMITS_RUN_MS' });
    assert.deepEqual([ends.code, errorLines(ends.stdout)], [2, [`${A}  error[memory-too-large]  the list of its 20,000,000 lines would pass the 256 MiB of memory the run may hold while judging the files for the script rule no-console`]]);
  });
});

test('test 1919: a large file whose thread runs out of the memory Node gives it ends the run with its name, though the rule says nothing when a file has no uses', async () => {
  await withSample(async (s) => {
    setRule(s, 'no-console', "export async function check({ files: [file] }) { const { uses } = await file.uses(); return (uses ?? []).map(() => ({ message: 'a use' })); }\n");
    large(s, A, ["import'a'\n".repeat(850_000)]);
    const ends = await run(s, CHECK, { node: ['--max-old-space-size=60'], budget: 'LIMITS_RUN_MS' });
    assert.deepEqual([ends.code, errorLines(ends.stdout)], [2, [`${A}  error[memory-too-large]  the run passed the memory Node gives its JavaScript while reading the uses of ${A} for the script rule no-console`]]);
  });
});

test('test 1940: a run that ends for its memory waits for none of its threads, which would take more of it meanwhile, and leaves its whole error and exit 2', async () => {
  await withSample(async (s, dir) => {
    setRule(s, 'no-console', TREE);
    large(s, A, ['a;'.repeat(4.3e6)]);
    const hook = join(dir, 'left.mjs');
    writeFileSync(hook, "import { writeSync } from 'node:fs';\nconst real = process.execve?.bind(process);\nprocess.execve = (...given) => { writeSync(2, 'left\\n'); real(...given); };\n");
    // Windows has no call that puts a program in the place of another, so there the run ends as any other.
    const left = process.platform === 'win32' ? '' : 'left\n';
    const node = [...inContainer(dir), '--import', pathToFileURL(hook).href];
    const result = await run(s, CHECK, { node, budget: 'LIMITS_RUN_MS', ...(left === '' ? {} : { stderr: /^left/ }) });
    assert.deepEqual([result.code, result.stderr], [2, left]);
    assert.ok(result.stdout.endsWith(`from calling tree() on ${A}, ${LARGER}, or ask the user to leave ${A} out of the types that list the rule no-console, then run lawcheck check again\n`), result.stdout);
  });
});

test('test 2145: a file that stops a run at memory: 512 passes at 1024, and the next line says to ask the user for more', async () => {
  const at = (memory: number, holds: (result: Awaited<ReturnType<typeof run>>) => void) => withSample(async (s) => {
    setRule(s, 'no-console', TREE);
    large(s, A, ['a;'.repeat(1_100_000)]);
    write(s, '.lawcheck/config.yaml', `memory: ${memory}\n`);
    holds(await run(s, CHECK, { budget: 'LIMITS_RUN_MS' }));
  });
  // Side by side, since one run after the other passes the budget of a test on a runner of CI.
  await Promise.all([
    at(512, (stops) => {
      assert.deepEqual([stops.code, errorLines(stops.stdout)], [2, [`${A}  error[memory-too-large]  the run passed the 512 MiB of memory it may hold while reading the tree of ${A} for the script rule no-console`]]);
      assert.ok(onAnyMachine(stops.stdout).endsWith(`, or to ${RAISED}, then run lawcheck check again\n`), stops.stdout);
    }),
    at(1024, (passes) => assert.deepEqual([passes.code, errorLines(passes.stdout)], [1, [`${A}  error[no-console]  program 1100000`]])),
  ]);
});

test('test 2126: a command that Node ends because its JavaScript is out of memory ends as memory-too-large, and not as a fault of Lawcheck', async () => {
  await withSample(async (s, dir) => {
    const hook = join(dir, 'full.mjs');
    writeFileSync(hook, "import { isMainThread } from 'node:worker_threads';\nif (isMainThread) process.on('worker', (worker) => setImmediate(() => worker.emit('error', Object.assign(new Error('full'), { code: 'ERR_WORKER_OUT_OF_MEMORY' }))));\n");
    const { code, stdout } = await run(s, CHECK, { node: ['--import', pathToFileURL(hook).href], budget: 'LIMITS_RUN_MS' });
    assert.deepEqual([code, errorLines(stdout)], [2, ['error[memory-too-large]  the run passed the memory Node gives its JavaScript while starting the command']]);
  });
});

test('test 2158: a run that passes its memory on the old text of a file ends with the name of the file, though its text of today is short', async () => {
  await withSample(async (s, dir) => {
    setRule(s, 'no-console', TREE);
    write(s, A, 'export const a = 2;\n');
    const result = await run(s, CHECK, { node: inContainer(dir), budget: 'LIMITS_RUN_MS' });
    assert.deepEqual([result.code, errorLines(result.stdout)], [2, [`${A}  error[memory-too-large]  the run passed the 256 MiB of memory it may hold while reading the tree of ${A} for the script rule no-console`]]);
  }, { onMain: (s) => large(s, A, ['a;'.repeat(4.3e6)]) });
});

test('test 2164: a rule about the whole project that asks for the tree of a file too large for the run ends it with the name of both, and under --tap as Bail out!', async () => {
  await inTemp(async (dir) => {
    const law = 'lawcheck: 0.1.0\nrules:\n  whole:\n    scope: project\n    why: because\ntypes:\n  src:\n    paths: ["src/**"]\n';
    const rule = "export async function check({ files }) { const { root } = await files.find(({ path }) => path === 'src/core/a.ts').tree(); return root.children.length > 0 ? [] : [{ message: 'is empty' }]; }\n";
    const repo = newRepository(join(dir, 'repo'), { '.lawcheck/law.yaml': law, '.lawcheck/rules/whole.mjs': rule });
    large(repo, A, ['a;'.repeat(4.3e6)]);
    const ends = await run(repo, [...CHECK, '--tap'], { node: inContainer(dir), budget: 'LIMITS_RUN_MS' });
    assert.equal(ends.code, 2);
    assert.match(ends.stdout, /^TAP version 14\nBail out! src\/core\/a\.ts memory-too-large: [^\n]* for the project-wide rule whole\n$/);
  });
});

test('test 2168: what the runtime of the parser prints in a thread does not stand beside the result', async () => {
  await withSample(async (s, dir) => {
    setRule(s, 'no-console', TREE);
    // Over 8 MiB, so a thread of its own reads it.
    large(s, A, ['/*', 'x'.repeat(9 * MiB), '*/\nexport const a = 1;\n']);
    const hook = join(dir, 'prints.mjs');
    writeFileSync(hook, "import { workerData } from 'node:worker_threads';\nif (workerData?.grammarDir !== undefined) process.stderr.write('Aborted()\\n');\n");
    const { code, stderr } = await run(s, CHECK, { node: ['--import', pathToFileURL(hook).href], budget: 'LIMITS_RUN_MS' });
    assert.deepEqual([code, stderr], [1, '']);
  });
});

test('test 2350: a parser that reaches the end of its memory in the command says so in the result alone, and prints nothing beside it', async () => {
  await withSample(async (s, dir) => {
    setRule(s, 'no-console', TREE);
    write(s, A, 'a<a,'.repeat(2048));
    // The parser may take 40 MiB here, so a small file reaches the end of its memory at once and long before the run reaches its own.
    const hook = join(dir, 'small-parser.mjs');
    writeFileSync(hook, `const { Memory } = WebAssembly;\nWebAssembly.Memory = class extends Memory { constructor(given) { super({ ...given, maximum: ${(40 * MiB) / 65536} }); } };\n`);
    const { code, stdout, stderr } = await run(s, CHECK, { node: ['--import', pathToFileURL(hook).href], budget: 'LIMITS_RUN_MS' });
    assert.deepEqual([code, errorLines(stdout), stderr], [2, [`${A}  error[memory-too-large]  the parser reached the 2048 MiB of memory it can use while reading the tree of ${A} for the script rule no-console`], '']);
  });
});
