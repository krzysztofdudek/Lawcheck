import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRuleFiles as loadRuleFilesWith, typeAll as typeAllWith, typingErrors as typingErrorsWith } from '../../dist/steps/opening/work-files.js';
import { stopped } from '../../dist/steps/running/stopped.js';
import { Unwritable } from '../../dist/core/doors/disk.js';
import { parseLaw } from '../../dist/core/law/parse-law.js';
import { ruleKinds } from '../../dist/core/law/rule-files.js';
import { Internal, Stop } from '../../dist/core/report/errors.js';
import { isBinary } from '../../dist/core/text/lines.js';
import { NoGit, GitFailed } from '../../dist/core/doors/git.js';
import { FULL_NEXT, VerdictsUnreadable } from '../../dist/core/doors/verdicts.js';
import { tools } from '../../dist/thread.js';


type Law = Parameters<typeof loadRuleFilesWith>[2];

type ToType = Parameters<typeof typingErrorsWith>[1];

type Extra = NonNullable<ToType['unreadable']>;

type ReadBytes = (path: string) => Uint8Array;

const asRead = (read: ReadBytes) => Object.assign((path: string) => read(path), { startsBinary: (path: string) => isBinary(read(path)) });

const typingErrors = (root: string, law: Law, files: string[], { read, unreadable }: { read: ReadBytes; unreadable?: Extra }) => typingErrorsWith(tools, { root, law, files, read: asRead(read), unreadable });

const typeAll = (root: string, law: Law, files: string[], { read, unreadable }: { read: ReadBytes; unreadable?: Extra }) => typeAllWith(tools, { root, law, files, read: asRead(read), unreadable }).typed;

const RULE_LAW = `lawcheck: 0.1.0
rules:
  scr:
    why: x
    context: ["docs/a.md"]
    companion: .lawcheck/rules/lib/c.mjs
  both:
    why: x
  none:
    why: x
  blank:
    why: x
  bin:
    why: x
  gone:
    why: x
    context: ["docs/missing.md", "docs/bad.md", "docs/binary.md", "docs/ok.md", "docs/bad.md"]
    companion: .lawcheck/rules/lib/c.mjs
  c1:
    why: x
    companion: other/c.mjs
  c2:
    why: x
    companion: .lawcheck/rules/lib/c.js
  c3:
    why: x
    companion: .lawcheck/rules/lib/missing.mjs
  c4:
    why: x
    companion: .lawcheck/rules/lib/b.mjs
  c5:
    why: x
    companion: .lawcheck/rules/lib/bad.mjs
  c6:
    why: x
    companion: .lawcheck/rules/lib/ok.mjs
    context: ["docs/ok.md"]
types:
  t:
    paths: ["src/**"]
`;

const RULE_ERRORS = [
  {
    "code": "law-invalid",
    "file": ".lawcheck/law.yaml",
    "line": 5,
    "message": "the script rule 'scr' takes no 'context'; only a reviewer rule does"
  },
  {
    "code": "law-invalid",
    "file": ".lawcheck/law.yaml",
    "line": 6,
    "message": "the script rule 'scr' takes no 'companion'; only a reviewer rule does"
  },
  {
    "code": "rule-file-without-entry",
    "file": ".lawcheck/rules/both.md",
    "line": null,
    "message": "the rule 'both' already has its script .lawcheck/rules/both.mjs",
    "next": "keep one of .lawcheck/rules/both.mjs and .lawcheck/rules/both.md, then run lawcheck check"
  },
  {
    "code": "rule-missing-file",
    "file": ".lawcheck/law.yaml",
    "line": 9,
    "message": "the rule 'none' has neither .lawcheck/rules/none.mjs nor .lawcheck/rules/none.md"
  },
  {
    "code": "rule-missing-file",
    "file": ".lawcheck/law.yaml",
    "line": 11,
    "message": "the file .lawcheck/rules/blank.md of the rule 'blank' holds only whitespace"
  },
  {
    "code": "law-invalid",
    "file": ".lawcheck/law.yaml",
    "line": 13,
    "message": "the file .lawcheck/rules/bin.md of the rule 'bin' is binary"
  },
  {
    "code": "law-invalid",
    "file": ".lawcheck/law.yaml",
    "line": 17,
    "message": "'context' of rule 'gone' names 'docs/missing.md', which is no file git lists here"
  },
  {
    "code": "law-invalid",
    "file": ".lawcheck/law.yaml",
    "line": 17,
    "message": "'context' of rule 'gone' names 'docs/binary.md', which is binary"
  },
  {
    "code": "law-invalid",
    "file": ".lawcheck/law.yaml",
    "line": 21,
    "message": "'companion' of rule 'c1' names 'other/c.mjs', which is no .mjs file in .lawcheck/rules/lib/"
  },
  {
    "code": "law-invalid",
    "file": ".lawcheck/law.yaml",
    "line": 24,
    "message": "'companion' of rule 'c2' names '.lawcheck/rules/lib/c.js', which is no .mjs file in .lawcheck/rules/lib/"
  },
  {
    "code": "law-invalid",
    "file": ".lawcheck/law.yaml",
    "line": 27,
    "message": "'companion' of rule 'c3' names '.lawcheck/rules/lib/missing.mjs', which is no file git lists here"
  },
  {
    "code": "law-invalid",
    "file": ".lawcheck/law.yaml",
    "line": 30,
    "message": "'companion' of rule 'c4' names '.lawcheck/rules/lib/b.mjs', which is binary"
  },
  {
    "code": "file-unreadable",
    "file": ".lawcheck/rules/lib/bad.mjs",
    "line": null,
    "message": "the file cannot be read (EACCES)"
  },
  {
    "code": "rule-file-without-entry",
    "file": ".lawcheck/rules/stray.mjs",
    "line": null,
    "message": "the file is no rule of the law and lies outside .lawcheck/rules/lib/"
  },
  {
    "code": "rule-file-without-entry",
    "file": ".lawcheck/rules/notes.txt",
    "line": null,
    "message": "the file is no rule of the law and lies outside .lawcheck/rules/lib/"
  }
];

const RULE_UNREADABLE = [
  {
    "code": "file-unreadable",
    "file": "docs/bad.md",
    "line": null,
    "message": "the file cannot be read (EACCES)"
  }
];

const RULE_REVIEWERS = {
  "blank": {
    "text": " \n\t\n",
    "context": [],
    "companion": null
  },
  "gone": {
    "text": "text .lawcheck/rules/gone.md\n",
    "context": [
      {
        "path": "docs/ok.md",
        "text": "text docs/ok.md\n"
      }
    ],
    "companion": {
      "path": ".lawcheck/rules/lib/c.mjs",
      "text": "text .lawcheck/rules/lib/c.mjs\n"
    }
  },
  "c1": {
    "text": "text .lawcheck/rules/c1.md\n",
    "context": [],
    "companion": null
  },
  "c2": {
    "text": "text .lawcheck/rules/c2.md\n",
    "context": [],
    "companion": null
  },
  "c3": {
    "text": "text .lawcheck/rules/c3.md\n",
    "context": [],
    "companion": null
  },
  "c4": {
    "text": "text .lawcheck/rules/c4.md\n",
    "context": [],
    "companion": null
  },
  "c5": {
    "text": "text .lawcheck/rules/c5.md\n",
    "context": [],
    "companion": null
  },
  "c6": {
    "text": "text .lawcheck/rules/c6.md\n",
    "context": [
      {
        "path": "docs/ok.md",
        "text": "text docs/ok.md\n"
      }
    ],
    "companion": {
      "path": ".lawcheck/rules/lib/ok.mjs",
      "text": "text .lawcheck/rules/lib/ok.mjs\n"
    }
  }
};

test('R-43: the files of the rules are sorted into scripts and reviewer rules, and each fault of a rule has its code, place and words', () => {
  const { law } = parseLaw(RULE_LAW);
  const files = ['.lawcheck/rules/scr.mjs', '.lawcheck/rules/both.mjs', '.lawcheck/rules/both.md', '.lawcheck/rules/blank.md', '.lawcheck/rules/bin.md', '.lawcheck/rules/gone.md', '.lawcheck/rules/c1.md', '.lawcheck/rules/c2.md', '.lawcheck/rules/c3.md', '.lawcheck/rules/c4.md', '.lawcheck/rules/c5.md', '.lawcheck/rules/c6.md', '.lawcheck/rules/lib/c.mjs', '.lawcheck/rules/lib/b.mjs', '.lawcheck/rules/lib/bad.mjs', '.lawcheck/rules/lib/ok.mjs', '.lawcheck/rules/stray.mjs', '.lawcheck/rules/notes.txt', 'docs/a.md', 'docs/bad.md', 'docs/binary.md', 'docs/ok.md', 'src/a.ts'];
  const asked: string[] = [];
  const kinds = ruleKinds(law!, files, (path) => {
    asked.push(path);
    if (path.endsWith('bad.md') || path.endsWith('bad.mjs')) throw Object.assign(new Error('denied'), { code: 'EACCES' });
    if (path === '.lawcheck/rules/bin.md' || path === 'docs/binary.md' || path.endsWith('lib/b.mjs')) return Buffer.from([0x61, 0, 0x62]);
    if (path === '.lawcheck/rules/blank.md') return Buffer.from(' \n\t\n');
    return Buffer.from(`text ${path}\n`);
  });
  assert.deepEqual(kinds.errors, RULE_ERRORS);
  assert.deepEqual(kinds.unreadable, RULE_UNREADABLE);
  assert.deepEqual([...kinds.scripts], ['scr']);
  assert.deepEqual(Object.fromEntries(kinds.reviewers), RULE_REVIEWERS);
  assert.ok(!asked.includes('.lawcheck/rules/scr.mjs') && !asked.includes('.lawcheck/rules/both.md') && !asked.includes('docs/a.md'));
});

test('R-43: typing the files leaves out what Lawcheck writes, names what could not be read first, and what overlaps only when all could be read', () => {
  const law = parseLaw('lawcheck: 0.1.0\n\ntypes:\n  a:\n    paths: ["**"]\n').law!;
  const overlapping = parseLaw('lawcheck: 0.1.0\n\ntypes:\n  a:\n    paths: ["**"]\n  b:\n    paths: ["src/**"]\n').law!;
  const denied = (code: string) => Object.assign(new Error(code), { code });
  const reads: string[] = [];
  const read = (path: string) => {
    reads.push(path);
    if (path === 'src/bad.ts') throw denied('EACCES');
    return Buffer.from('x\n');
  };
  const files = ['.lawcheck/verdicts', '.lawcheck/.gitattributes', 'src/a.ts', 'src/bad.ts', 'src/z.ts'];
  const extra = [
    { code: 'file-unreadable', file: 'src/bad.ts', line: null, message: 'the extra one of the same file' },
    { code: 'file-unreadable', file: 'src/other.ts', line: null, message: 'the extra one of another file' },
  ];
  const plain = typingErrors('/nowhere', law, files, { read });
  assert.deepEqual(reads, ['src/a.ts', 'src/bad.ts', 'src/z.ts']);
  assert.deepEqual(plain.typed.map((f) => f.path), ['src/a.ts', 'src/z.ts']);
  assert.deepEqual(plain.errors, [{ code: 'file-unreadable', file: 'src/bad.ts', line: null, message: 'the file cannot be read (EACCES)' }]);
  const withExtra = typingErrors('/nowhere', law, files, { read, unreadable: extra });
  assert.deepEqual(withExtra.errors.map((e) => [e.file, e.message]), [['src/bad.ts', 'the file cannot be read (EACCES)'], ['src/other.ts', 'the extra one of another file']]);
  const onlyExtra = typingErrors('/nowhere', law, ['src/a.ts'], { read: () => Buffer.from('x\n'), unreadable: extra });
  assert.deepEqual(onlyExtra.errors, extra);
  assert.deepEqual(onlyExtra.typed.map((f) => f.path), ['src/a.ts']);
  const none = typingErrors('/nowhere', law, ['src/a.ts'], { read: () => Buffer.from('x\n') });
  assert.deepEqual(none.errors, []);
  const overlap = typingErrors('/nowhere', overlapping, ['src/a.ts', 'lib/b.ts'], { read: () => Buffer.from('x\n') });
  assert.deepEqual(overlap.errors.map((e) => [e.code, e.file]), [['type-overlap', 'src/a.ts']]);
  const both = typingErrors('/nowhere', overlapping, ['src/a.ts', 'src/bad.ts'], { read });
  assert.deepEqual(both.errors.map((e) => [e.code, e.file]), [['file-unreadable', 'src/bad.ts']]);
  assert.deepEqual(typeAll('/nowhere', law, ['src/a.ts', '.lawcheck/verdicts'], { read: () => Buffer.from('x\n') }).map((f) => f.path), ['src/a.ts']);
  assert.throws(() => typeAll('/nowhere', law, ['src/bad.ts'], { read }), (error: unknown) => error instanceof Stop && error.errors.length === 1 && error.errors[0]!.file === 'src/bad.ts');
  assert.equal(new Stop([]).message, 'stopped');
  assert.equal(new Stop([{ code: 'usage', file: null, line: null, message: 'm' }]).message, 'm');
  assert.throws(() => typeAll('/nowhere', law, ['src/bad.ts'], { read, unreadable: extra }), (error: unknown) => error instanceof Stop && error.errors.length === 2 && error.message === 'the file cannot be read (EACCES)');
});

test('R-43: stopped turns each failure of a step into the errors it reports, and lets any other one through', async () => {
  const item = { code: 'usage', file: null, line: null, message: 'm' };
  assert.equal(await stopped(() => 5), 5);
  assert.equal(await stopped(async () => 6), 6);
  assert.deepEqual(await stopped(() => { throw new Stop([item]); }), { errors: [item] });
  assert.deepEqual(await stopped(() => { throw new Stop([item], 3); }), { errors: [item], calls: 3 });
  assert.deepEqual(await stopped(() => { throw new Unwritable('p', 'EACCES'); }), { errors: [{ code: 'file-unwritable', file: 'p', line: null, message: 'cannot be written (EACCES)' }] });
  assert.deepEqual(await stopped(() => { throw new Unwritable('p', 'EACCES', 'make room'); }), { errors: [{ code: 'file-unwritable', file: 'p', line: null, message: 'cannot be written (EACCES)', next: 'make room' }] });
  assert.deepEqual(await stopped(() => { throw new VerdictsUnreadable('EACCES'); }), { errors: [{ code: 'file-unreadable', file: '.lawcheck/verdicts', line: null, message: 'the file cannot be read (EACCES)' }] });
  assert.deepEqual(await stopped(() => { throw new VerdictsUnreadable('it holds more than 16 MiB'); }), {
    errors: [{ code: 'file-unreadable', file: '.lawcheck/verdicts', line: null, message: 'the file cannot be read (it holds more than 16 MiB)', next: FULL_NEXT }],
  });
  assert.deepEqual(await stopped(() => { throw new NoGit('git cannot be started'); }), { errors: [{ code: 'no-git', file: null, line: null, message: 'git cannot be started' }] });
  await assert.rejects(stopped(() => { throw new GitFailed('git status failed'); }), (error: unknown) => error instanceof Internal && error.message === 'git status failed');
  const own = new RangeError('mine');
  await assert.rejects(stopped(async () => { throw own; }), (error: unknown) => error === own);
});

test('R-43: the faults of the rule files come in the order of the rules and of their context', () => {
  const { law } = parseLaw('lawcheck: 0.1.0\nrules:\n  p1:\n    why: x\n    context: ["docs/a.md", "docs/b.md"]\n  p2:\n    why: x\n    context: ["docs/c.md", "docs/d.md"]\ntypes:\n  t:\n    paths: ["src/**"]\n');
  const files = ['.lawcheck/rules/p1.md', '.lawcheck/rules/p2.md', 'docs/a.md', 'docs/b.md', 'docs/c.md', 'docs/d.md'];
  const denied = Object.assign(new Error('denied'), { code: 'EACCES' });
  const both = ruleKinds(law!, files, (path) => {
    if (path.startsWith('.lawcheck/rules/') || path === 'docs/a.md' || path === 'docs/c.md') throw denied;
    return Buffer.from(`text ${path}\n`);
  });
  assert.deepEqual(both.errors.map((e) => e.file), ['.lawcheck/rules/p1.md', '.lawcheck/rules/p2.md']);
  assert.deepEqual(both.unreadable.map((e) => e.file), ['docs/a.md', 'docs/c.md']);
  const read = ruleKinds(law!, files, (path) => Buffer.from(`text ${path}\n`));
  assert.deepEqual(read.errors, []);
  assert.deepEqual(read.reviewers.get('p1')!.context.map((c) => c.path), ['docs/a.md', 'docs/b.md']);
  assert.deepEqual(read.reviewers.get('p2')!.context.map((c) => c.path), ['docs/c.md', 'docs/d.md']);
  const mixed = ruleKinds(law!, files, (path) => {
    if (path === 'docs/b.md' || path === 'docs/c.md' || path === 'docs/d.md') throw denied;
    return Buffer.from(`text ${path}\n`);
  });
  assert.deepEqual(mixed.unreadable.map((e) => e.file), ['docs/b.md', 'docs/c.md', 'docs/d.md']);
  assert.deepEqual(mixed.reviewers.get('p1')!.context.map((c) => c.path), ['docs/a.md']);
});
