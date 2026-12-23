import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { GRAMMARS, PARSE_THREAD } from '../../dist/adapters/own-files/package.js';
import { openReader } from '../../dist/adapters/readers/rule-reads.js';
import { readerOf, siblingsOf } from '../../dist/adapters/readers/choose-reader.js';
import { POOL_CHARS, POOL_HEAP_BYTES } from '../../dist/adapters/readers/parse-pool.js';
import { isBinary } from '../../dist/core/text/lines.js';
import { record } from '../../dist/thread.js';
import { later, turn } from '../harness/time.ts';
import { enc, GROUP_FILES, withRoot } from './readers-shared.ts';

type Files = Record<string, string>;

// One file with uses in every language a reader reads, and what it uses, in a folder of its own.
const LANGUAGES: Files = {
  ...GROUP_FILES,
  'c/app/a.c': '#include "../lib/b.h"\nint a(void) { return b(); }\n',
  'c/lib/b.h': 'int b(void);\n',
  'cc/app/a.cpp': '#include "../lib/b.hpp"\nint a() { return b(); }\n',
  'cc/lib/b.hpp': 'int b();\n',
  'go.mod': 'module example.com/m\n\ngo 1.22\n',
  'go/app/a.go': 'package app\n\nimport "example.com/m/go/lib"\n\nvar A = lib.B\n',
  'go/lib/b.go': 'package lib\n\nvar B = 1\n',
  'js/app/a.js': "import { b } from '../lib/b.js';\nexport const a = b;\n",
  'js/lib/b.js': 'export const b = 1;\n',
  'php/app/a.php': "<?php\nrequire __DIR__ . '/../lib/b.php';\n",
  'php/lib/b.php': '<?php\n$b = 1;\n',
  'py/app/a.py': 'from ..lib.b import b\n',
  'py/app/__init__.py': '',
  'py/lib/__init__.py': '',
  'py/lib/b.py': 'b = 1\n',
  'ts/app/a.ts': "import { b } from '../lib/b';\nexport const a = b;\n",
  'ts/app/c.tsx': "import { b } from '../lib/b';\nexport const c = <p>{b}</p>;\n",
  'ts/lib/b.ts': 'export const b = 1;\n',
  'css/app/a.css': '@import "../lib/b.css";\n',
  'css/lib/b.css': 'p {}\n',
  'html/app/a.html': '<script src="../lib/b.js"></script>\n',
  'html/lib/b.js': 'start();\n',
  'scss/app/a.scss': '@use "../lib/b";\n',
  'scss/lib/_b.scss': '$b: 1;\n',
  'sh/app/a.sh': '. "$(dirname "$0")/../lib/b.sh"\n',
  'sh/lib/b.sh': 'echo b\n',
  'zsh/app/a.zsh': 'source "${0:h}/../../sh/lib/b.sh"\n',
  'vue/a.vue': '<script lang="ts">\nimport { b } from "../ts/lib/b";\n</script>\n',
};

const inFolders = (count: number, files: Files): Files => Object.fromEntries(Array.from({ length: count }, (_, at) => Object.entries(files).map(([path, text]) => [`r${at}/${path}`, text] as const)).flat());

function opened(root: string, files: Files, threads: number, { threadBytes, threadsFrom = 100 }: { threadBytes?: number; threadsFrom?: number } = {}) {
  const paths = Object.keys(files).sort();
  const siblings = siblingsOf(paths);
  const bytes = Object.assign((path: string) => enc.encode(files[path]!), { startsBinary: (path: string) => isBinary(enc.encode(files[path]!)) });
  const reader = openReader({ root, files: paths, record, threads, threadsFrom, ...(threadBytes === undefined ? {} : { threadBytes }), bytes, ownerOf: (path) => (files[path] === undefined ? undefined : 'owner'), typeOf: () => 'owner' });
  const bound = (portion: string[]) => portion.map((path) => ({ path, text: files[path]! }));
  // The rules of one portion, a tree rule and one that reads uses, and may_use after them.
  const judge = async (portion: string[], { treeRule = true, usesRule = true } = {}) => {
    const judged = bound(portion);
    reader.expectUses(portion);
    const [trees, uses] = [reader.serve(judged, 'the script rule trees'), reader.serve(judged, 'the script rule uses')];
    const out: unknown[] = [];
    for (const file of treeRule ? judged : []) out.push(await trees('tree', file));
    for (const file of usesRule ? judged : []) out.push(await uses('uses', file));
    const outcome = await reader.uses(judged.flatMap(({ path, text }) => {
      const one = readerOf(path, text, siblings);
      return one.reader ? [{ path, view: one.view }] : [];
    }));
    reader.letGo();
    return { out, outcome };
  };
  return { paths, reader, judge };
}

interface Sent {
  path: string;
  tree: boolean;
  wanted?: { file: string; uses: boolean; declarations: boolean };
}

// The jobs the readers send to their threads while the body runs.
async function sent(body: () => Promise<unknown>): Promise<Sent[]> {
  const jobs: Sent[] = [];
  const { postMessage } = Worker.prototype;
  Worker.prototype.postMessage = function (this: Worker, ...args: Parameters<Worker['postMessage']>) {
    const [message] = args as [Sent & { content?: string }];
    if (typeof message?.content === 'string') jobs.push(message);
    return postMessage.apply(this, args);
  };
  try {
    await body();
  } finally {
    Worker.prototype.postMessage = postMessage;
  }
  return jobs;
}

const halves = (paths: string[]) => [paths.slice(0, paths.length / 2), paths.slice(paths.length / 2)];

test('test 1990: threads give every language the trees and the uses that the tool reads alone, one file after another', async () => {
  const files = inFolders(4, LANGUAGES);
  const answers = async (threads: number) => withRoot(async (root) => {
    const { paths, judge } = opened(root, files, threads);
    const out = [];
    for (const portion of halves(paths)) out.push(await judge(portion));
    return out;
  });
  const alone = await answers(1);
  const resolved = alone.flatMap(({ outcome }) => ('uses' in outcome ? [...outcome.uses] : [])).filter(([, uses]) => uses.some(({ answer }) => answer.kind === 'file')).map(([path]) => path);
  for (const at of ['c/app/a.c', 'cc/app/a.cpp', 'cs/domain/Order.cs', 'go/app/a.go', 'j/domain/Order.java', 'js/app/a.js', 'k/domain/Watch.kt', 'php/app/a.php', 'py/app/a.py', 'ts/app/a.ts', 'ts/app/c.tsx', 'vue/a.vue', 'css/app/a.css', 'html/app/a.html', 'scss/app/a.scss', 'sh/app/a.sh', 'zsh/app/a.zsh', 'sw/src/domain/Order.swift']) assert.ok(resolved.some((path) => path.endsWith(at)), at);
  assert.deepEqual(await answers(3), alone);
});

test('test 1991: a file is parsed once for its tree, its uses and may_use, and once more for its names when its language needs them before its portion comes and no cache holds them', async () => {
  const files = inFolders(10, { 'a.ts': "import { b } from './b';\nexport const a = b;\n", 'b.ts': 'export const b = 1;\n', 'A.java': 'package a;\npublic class A { B b; }\n', 'B.java': 'package a;\npublic class B {}\n' });
  await withRoot(async (root) => {
    const jobsOf = async () => {
      const { paths, judge } = opened(root, files, 3);
      const [first, second] = halves(paths);
      return { first: await sent(() => judge(first!)), second: await sent(() => judge(second!)), portions: [first!, second!] };
    };
    const kinds = (jobs: Sent[], of: string[]) => {
      const seen = new Map<string, string[]>(of.map((path) => [path, []]));
      for (const { path, tree, wanted } of jobs) seen.set(path, [...(seen.get(path) ?? []), [tree ? 'tree' : '', wanted?.uses ? 'uses' : '', wanted?.declarations ? 'names' : ''].filter(Boolean).join('+')]);
      return [...seen].map(([path, all]) => `${path.replace(/^r\d+\//, '')} ${all.join(', ')}`).filter((line, at, all) => all.indexOf(line) === at).sort();
    };
    const cold = await jobsOf();
    assert.deepEqual(kinds(cold.first, cold.portions[0]!), ['A.java names', 'A.java tree+uses+names', 'B.java names', 'B.java tree+uses+names', 'a.ts tree+uses', 'b.ts tree+uses']);
    assert.deepEqual(kinds(cold.second, cold.portions[1]!), ['A.java tree+uses', 'B.java tree+uses', 'a.ts tree+uses', 'b.ts tree+uses']);
    const count = (jobs: Sent[]) => jobs.length;
    assert.deepEqual([count(cold.first), count(cold.second)], [20 + 10, 20]);
    const warm = await jobsOf();
    assert.deepEqual([count(warm.first), count(warm.second)], [20, 20]);
  });
});

test('test 1992: when readers fail on several files in the threads, the first by its path is named, each time', async () => {
  const deep = `x = ${'('.repeat(20_000)}1${')'.repeat(20_000)}\n`;
  const files: Files = { ...Object.fromEntries(Array.from({ length: 20 }, (_, at) => [`f${String(at).padStart(2, '0')}.rb`, `class F${at}\nend\n`])), 'f07.rb': deep, 'f03.rb': `# a comment that makes it the longer one\n${deep}` };
  for (let run = 0; run < 5; run++) {
    await withRoot(async (root) => {
      const { paths, judge } = opened(root, files, 3);
      const { outcome } = await judge(paths, { treeRule: run % 2 === 0, usesRule: false });
      assert.ok('error' in outcome);
      assert.deepEqual([outcome.error.code, outcome.error.file], ['parser-failed', 'f03.rb']);
    });
  }
});

test('test 1993: a file that outgrows the heap of a thread is read by a thread of its own, and the pool goes on with the others', async () => {
  const files: Files = { ...numbered(20, "import x from './b';\n"), 'b.ts': 'export default 1;\n' };
  const large = 'f05.ts';
  const { postMessage } = Worker.prototype;
  let isLost = false;
  // Node ends the thread so when its objects outgrow the heap it has.
  Worker.prototype.postMessage = function (this: Worker, ...args: Parameters<Worker['postMessage']>) {
    if (isLost || (args[0] as Sent).path !== large) return postMessage.apply(this, args);
    isLost = true;
    later(() => this.emit('error', Object.assign(new Error('JS heap out of memory'), { code: 'ERR_WORKER_OUT_OF_MEMORY' })));
  };
  try {
    await withRoot(async (root) => {
      const { paths, judge } = opened(root, files, 3);
      const jobs = await sent(async () => {
        const { outcome } = await judge(paths, { treeRule: false, usesRule: false });
        assert.ok('uses' in outcome, JSON.stringify(outcome).slice(0, 300));
        assert.deepEqual([large, 'f06.ts', 'f19.ts'].map((path) => outcome.uses.get(path)!.length), [1, 1, 1]);
      });
      assert.equal(jobs.filter(({ path }) => path === large).length, 2);
      assert.equal(jobs.length, paths.length + 1);
    });
  } finally {
    Worker.prototype.postMessage = postMessage;
  }
});

test('test 2281: a thread whose parser is full gives no answer for its file, which another thread then reads, and no rule is told that the file has no tree', async () => {
  const files: Files = { ...numbered(20, "import x from './b';\n"), 'b.ts': 'export default 1;\n' };
  // The first file a rule asks for, since a later one would be read ahead again.
  const dense = 'b.ts';
  const { postMessage } = Worker.prototype;
  let isFull = false;
  Worker.prototype.postMessage = function (this: Worker, ...args: Parameters<Worker['postMessage']>) {
    const { path, id } = args[0] as Sent & { id: number };
    if (isFull || path !== dense) return postMessage.apply(this, args);
    isFull = true;
    queueMicrotask(() => this.emit('message', { id, tree: null, failed: 'aborted', parserFull: true }));
  };
  try {
    await withRoot(async (root) => {
      const { paths, judge } = opened(root, files, 3);
      const jobs = await sent(async () => {
        const { out } = await judge(paths, { usesRule: false });
        assert.deepEqual(out.map((answer) => (answer as { absent: string | null }).absent), paths.map(() => null));
      });
      assert.ok(isFull);
      assert.equal(jobs.filter(({ path }) => path === dense).length, 2);
    });
  } finally {
    Worker.prototype.postMessage = postMessage;
  }
});

test('test 1994: what a parse found answers only for the text it read, so the same path with another text gets the uses of that text, in the same portion and in the next', async () => {
  const files: Files = { 'a.ts': "import { b } from './b';\n", 'b.ts': '', 'c.ts': '' };
  await withRoot(async (root) => {
    const { reader } = opened(root, files, 1);
    const siblings = siblingsOf(Object.keys(files));
    const usesOf = async (text: string) => {
      const one = readerOf('a.ts', text, siblings);
      const outcome = await reader.uses([{ path: 'a.ts', view: one.reader ? one.view : null }]);
      assert.ok('uses' in outcome);
      return outcome.uses.get('a.ts')!.map(({ line, answer }) => `${line} ${answer.kind === 'file' ? answer.file : answer.kind}`);
    };
    const other = "\nimport { c } from './c';\n";
    reader.expectUses(['a.ts']);
    await reader.serve([{ path: 'a.ts', text: files['a.ts']! }], 'the script rule trees')('tree', { path: 'a.ts', text: files['a.ts']! });
    assert.deepEqual(await usesOf(other), ['2 c.ts']);
    assert.deepEqual(await usesOf(files['a.ts']!), ['1 b.ts']);
    assert.deepEqual(await usesOf(other), ['2 c.ts']);
    reader.letGo();
    assert.deepEqual(await usesOf(''), []);
  });
});

test('test 1995: a check of a few files starts no thread, and one of more than 1 MiB of code reads its uses on threads', async () => {
  const filesOf = (count: number, pad: number): Files => Object.fromEntries(Array.from({ length: count }, (_, at) => [`f${at}.ts`, `import { f } from './f${(at + 1) % count}';\n// ${'x'.repeat(pad)}\n`]));
  const jobsFor = (files: Files) => withRoot(async (root) => {
    const paths = Object.keys(files).sort();
    const siblings = siblingsOf(paths);
    const bytes = Object.assign((path: string) => enc.encode(files[path]!), { startsBinary: () => false });
    const reader = openReader({ root, files: paths, record, threads: 3, bytes, ownerOf: () => 'owner', typeOf: () => 'owner' });
    return (await sent(() => reader.uses(paths.map((path) => ({ path, view: (readerOf(path, files[path]!, siblings) as { view: null }).view }))))).length;
  });
  assert.equal(await jobsFor(filesOf(60, 100)), 0);
  assert.equal(await jobsFor(filesOf(60, 20_000)), 60);
});

test('test 1996: a file over 192 KiB goes to no thread of the pool, whether a rule reads trees ahead or the run reads uses, and has the same answers', async () => {
  const line = "import x from './b';\n";
  const filesOf = (pad: number): Files => ({ ...Object.fromEntries(Array.from({ length: 20 }, (_, at) => [`f${String(at).padStart(2, '0')}.ts`, line])), 'f05.ts': `${line}// ${'x'.repeat(pad)}\n`, 'b.ts': 'export default 1;\n' });
  assert.equal(POOL_CHARS, 192 * 1024);
  for (const treeRule of [true, false]) {
    const answers: unknown[] = [];
    for (const pad of [10, POOL_CHARS]) {
      const files = filesOf(pad);
      await withRoot(async (root) => {
        const { paths, judge } = opened(root, files, 3);
        const jobs = await sent(async () => {
          const { outcome } = await judge(paths, { treeRule, usesRule: false });
          assert.ok('uses' in outcome);
          answers.push([...outcome.uses].sort());
        });
        assert.deepEqual([jobs.length, jobs.filter(({ path }) => path === 'f05.ts').length], pad === 10 ? [paths.length, 1] : [paths.length - 1, 0]);
      });
    }
    assert.deepEqual(answers[1], answers[0]);
  }
});

test('test 1997: the densest text a thread of the pool takes needs no more than two thirds of the heap it has, since V8 can end the whole process when a thread outgrows its heap', async () => {
  const dense = [
    ['A.cs', 'csharp', 'class A { void m() {', 'B.C();', '}}\n'],
    ['B.cs', 'csharp', '', '[A]', 'class A{}'],
    ['C.cs', 'csharp', 'class A { object a = ', 'a.b.', 'c; }'],
    ['a.kt', 'kotlin', 'package a\nfun m() {\n', 'B()\n', '}\n'],
    ['a.php', 'php', '<?php\n', 'use A;\n', ''],
    ['a.rb', 'ruby', '', 'A;', ''],
  ] as const;
  await Promise.all(dense.map(async ([path, language, head, body, end]) => {
    // A thread as the pool starts it, without the time the pool gives a parse, which a slow computer would pass here.
    const thread = new Worker(PARSE_THREAD, { workerData: { grammarDir: GRAMMARS }, resourceLimits: { maxOldGenerationSizeMb: (POOL_HEAP_BYTES * 2) / 3 / 1024 / 1024, maxYoungGenerationSizeMb: 64 } });
    try {
      const content = head + body.repeat(Math.floor((POOL_CHARS - head.length - end.length) / body.length)) + end;
      thread.postMessage({ id: 1, path, content, tree: true, wanted: { file: path, language, uses: true, declarations: true } });
      const [answer] = (await once(thread, 'message')) as [{ tree: unknown; uses?: Uint8Array }];
      assert.ok(answer.tree !== null && answer.uses !== undefined, path);
    } finally {
      await thread.terminate();
    }
  }));
});

const numbered = (count: number, text: string): Files => Object.fromEntries(Array.from({ length: count }, (_, at) => [`f${String(at).padStart(2, '0')}.ts`, text]));

test('test 2120: a thread that ends while it reads the tree of a file takes nothing from the uses another thread found in it', async () => {
  const files: Files = { ...numbered(20, "import x from './b';\n"), 'b.ts': 'export default 1;\n' };
  const last = 'f19.ts';
  await withRoot(async (root) => {
    const { paths, reader } = opened(root, files, 3);
    const judged = paths.map((path) => ({ path, text: files[path]! }));
    const first = judged.find(({ path }) => path === 'f00.ts')!;
    const ended = Promise.withResolvers<void>();
    let isEnding = false;
    const { postMessage } = Worker.prototype;
    // The thread that has the tree of the first file ends, and the uses of the last file come only after that.
    Worker.prototype.postMessage = function (this: Worker, ...args: Parameters<Worker['postMessage']>) {
      const [job] = args as [Sent];
      if (job.path === last && !job.tree) return void ended.promise.then(() => later(() => postMessage.apply(this, args)));
      if (isEnding || job.path !== first.path || !job.tree) return postMessage.apply(this, args);
      isEnding = true;
      this.once('exit', () => ended.resolve());
      void this.terminate();
    };
    try {
      const uses = reader.serve(judged, 'the script rule uses')('uses', first);
      await turn();
      const tree = reader.serve(judged, 'the script rule trees')('tree', first);
      assert.deepEqual(((await uses) as { uses: { line: number }[] | null }).uses?.map(({ line }) => line), [1]);
      assert.equal(((await tree) as { absent: string | null }).absent, null);
    } finally {
      Worker.prototype.postMessage = postMessage;
      reader.letGo();
    }
  });
});

test('test 2121: a reader that fails on a short file and on a longer one after it names the short one, though it waits for others to start the threads', async () => {
  const deep = `x = ${'('.repeat(20_000)}1${')'.repeat(20_000)}\n`;
  const files: Files = { 'a.rb': deep, 'b.rb': `# ${'x'.repeat(POOL_CHARS)}\n${deep}`, 'c.rb': 'class C\nend\n' };
  for (const threads of [1, 3]) {
    await withRoot(async (root) => {
      const { paths, judge } = opened(root, files, threads, { threadsFrom: 1024 * 1024 });
      const { outcome } = await judge(paths, { treeRule: false, usesRule: false });
      assert.ok('error' in outcome);
      assert.deepEqual([outcome.error.code, outcome.error.file], ['parser-failed', 'a.rb']);
    });
  }
});

test('test 2122: a tree asked for after the uses of its file are resolved does not find them again', async () => {
  const files: Files = { ...numbered(20, "import x from './b';\n"), 'b.ts': 'export default 1;\n' };
  await withRoot(async (root) => {
    const { paths, reader } = opened(root, files, 3);
    const judged = paths.map((path) => ({ path, text: files[path]! }));
    reader.expectUses(paths);
    const uses = reader.serve(judged, 'the script rule uses');
    for (const file of judged) await uses('uses', file);
    const trees = reader.serve(judged, 'the script rule trees');
    const jobs = await sent(async () => {
      for (const file of judged) await trees('tree', file);
    });
    assert.deepEqual([jobs.length, jobs.filter(({ wanted }) => wanted !== undefined).length], [paths.length, 0]);
    reader.letGo();
  });
});

test('test 2128: what the parses of a portion found is let go with the portion, so the next one reads its files itself', async () => {
  const files: Files = { ...numbered(20, "import x from './b';\n"), 'b.ts': 'export default 1;\n' };
  await withRoot(async (root) => {
    const { paths, reader } = opened(root, files, 3);
    const judged = paths.map((path) => ({ path, text: files[path]! }));
    const siblings = siblingsOf(paths);
    const toRead = judged.map(({ path, text }) => ({ path, view: (readerOf(path, text, siblings) as { view: null }).view }));
    reader.expectUses(paths);
    const trees = reader.serve(judged, 'the script rule trees');
    for (const file of judged) await trees('tree', file);
    reader.letGo();
    assert.equal((await sent(() => reader.uses(toRead))).length, paths.length);
  });
});

test('test 2155: a tree that comes after its portion has ended is not kept for the next one', async () => {
  const files: Files = numbered(20, 'export const a = 1;\n');
  await withRoot(async (root) => {
    const { paths, reader } = opened(root, files, 3);
    const judged = paths.map((path) => ({ path, text: files[path]! }));
    let answered = 0;
    const allAnswered = Promise.withResolvers<void>();
    const onWorker = (worker: Worker) => void worker.on('message', () => {
      if (++answered === paths.length) allAnswered.resolve();
    });
    const held: (() => void)[] = [];
    let isHolding = true;
    const { postMessage } = Worker.prototype;
    // The threads get every job but the first only once the portion has ended.
    Worker.prototype.postMessage = function (this: Worker, ...args: Parameters<Worker['postMessage']>) {
      if (isHolding && (args[0] as Sent).path !== paths[0]) held.push(() => postMessage.apply(this, args));
      else postMessage.apply(this, args);
    };
    process.on('worker', onWorker);
    try {
      await reader.serve(judged, 'the script rule trees')('tree', judged[0]!);
      reader.letGo();
      isHolding = false;
      for (const post of held) post();
      await allAnswered.promise;
      await turn();
      const trees = reader.serve(judged, 'the script rule trees');
      const again = await sent(async () => {
        for (const file of judged) await trees('tree', file);
      });
      assert.equal(again.length, paths.length);
    } finally {
      Worker.prototype.postMessage = postMessage;
      process.off('worker', onWorker);
      reader.letGo();
    }
  });
});
