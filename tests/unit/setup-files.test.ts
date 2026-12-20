import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { configErrors as configErrorsWith, loadConfigured } from '../../dist/steps/opening/configured.js';
import { loadRuleFiles as loadRuleFilesWith, ruleFileErrors as ruleFileErrorsWith } from '../../dist/steps/opening/work-files.js';
import { lawErrors as lawErrorsWith, loadLaw as loadLawWith } from '../../dist/steps/opening/work-law.js';
import { isReadThroughLink as linked } from '../../dist/adapters/disk/places.js';
import { onceReader } from '../../dist/adapters/disk/once-reader.js';
import { Stop, TextTooLarge } from '../../dist/core/report/errors.js';
import { isBinary } from '../../dist/core/text/lines.js';
import { hide, useKeys } from '../../dist/keys.js';
import { tools } from '../../dist/thread.js';
import { inTemp, newRepository, write } from '../acceptance/helpers.ts';
import { platformSkip } from '../harness/tool.ts';

const { git: toolGit, record } = tools;

type Law = Parameters<typeof loadRuleFilesWith>[2];

const lawErrors = (root: string) => lawErrorsWith(record, root);

const loadLaw = (root: string) => loadLawWith(record, root);

const configErrors = (root: string) => configErrorsWith(tools, root);

const loadConfig = (root: string) => loadConfigured(tools, root).config;

const ruleFileErrors = (root: string, law: Law) => ruleFileErrorsWith(toolGit, root, law);

const loadRuleFiles = (root: string, law: Law, withContext?: boolean) => loadRuleFilesWith(toolGit, root, law, withContext);

test('R-43: a file read twice is counted once, a binary one stays binary, a failure stays the same failure, and a run reads at most 128 MiB', async () => {
  await inTemp(async (dir) => {
    const MiB = 1024 * 1024;
    const line = `${'x'.repeat(99)}\n`;
    const full = Buffer.concat([Buffer.from(line.repeat(Math.floor((16 * MiB) / 100))), Buffer.alloc((16 * MiB) % 100, 0x79)]);
    assert.equal(full.length, 16 * MiB);
    for (let i = 0; i < 8; i++) write(dir, `f${i}.txt`, full);
    write(dir, 'one.txt', 'x\n');
    write(dir, 'bin.dat', Buffer.from([1, 0, 2]));
    const read = onceReader(dir);
    assert.equal(read('f0.txt').length, 16 * MiB);
    assert.equal(read('f0.txt').length, 16 * MiB);
    assert.equal(isBinary(read('bin.dat')), true);
    assert.equal(isBinary(read('bin.dat')), true);
    for (let i = 1; i < 8; i++) assert.equal(read(`f${i}.txt`).length, 16 * MiB);
    assert.equal(read('f7.txt').length, 16 * MiB);
    let failure: unknown;
    try {
      read('one.txt');
    } catch (error) {
      failure = error;
    }
    assert.ok(failure instanceof TextTooLarge);
    assert.equal(failure.path, 'one.txt');
    assert.equal(failure.bytes, 128 * MiB + 2);
    assert.throws(() => read('one.txt'), (error: unknown) => error === failure);
    assert.throws(() => read('missing.txt'), (error: unknown) => (error as { code?: string }).code === 'ENOENT');
    assert.equal(read('f3.txt').length, 16 * MiB);
  });
});

const LAW_LINES = (count: number) => `lawcheck: 0.1.0\nrules:\n${Array.from({ length: count }, (_, i) => `  r${i}:\n    why: x\n`).join('')}`;

test('R-43: the law that cannot be read, is too large or does not parse is law-invalid or file-too-large, with its line', async () => {
  await inTemp(async (dir) => {
    const root = join(dir, 'root');
    mkdirSync(root);
    const first = lawErrors(root);
    assert.deepEqual(first, { errors: [{ code: 'law-invalid', file: '.lawcheck/law.yaml', line: 1, message: 'the law cannot be read (ENOENT)' }] });
    write(root, '.lawcheck/law.yaml', `lawcheck: 0.1.0\n#${'x'.repeat(1024 * 1024)}\n`);
    assert.deepEqual(lawErrors(root), {
      errors: [{
        code: 'file-too-large',
        file: '.lawcheck/law.yaml',
        line: 1,
        message: 'the law holds 1,048,594 bytes, more than the 1 MiB a law may hold',
        next: 'make .lawcheck/law.yaml hold less than its limits (1 MiB, 10,000 rules and 1,000 types), then run lawcheck check',
      }],
    });
    const exact = `lawcheck: 0.1.0\n#${'x'.repeat(1024 * 1024 - 18)}\n`;
    assert.equal(Buffer.byteLength(exact), 1024 * 1024);
    write(root, '.lawcheck/law.yaml', exact);
    assert.ok('law' in lawErrors(root));
    write(root, '.lawcheck/law.yaml', LAW_LINES(10_001));
    const many = lawErrors(root) as { errors: { code: string; file: string; line: number; message: string; next: string }[] };
    assert.equal(many.errors.length, 1);
    assert.deepEqual([many.errors[0]!.code, many.errors[0]!.file, many.errors[0]!.line, many.errors[0]!.message], ['file-too-large', '.lawcheck/law.yaml', 2, 'the law holds 10,001 rules, more than the 10,000 a law may hold']);
    assert.equal(many.errors[0]!.next, 'make .lawcheck/law.yaml hold less than its limits (1 MiB, 10,000 rules and 1,000 types), then run lawcheck check');
    write(root, '.lawcheck/law.yaml', 'lawcheck: 0.1.0\nbogus: 1\n');
    assert.deepEqual(lawErrors(root), { errors: [{ code: 'law-invalid', file: '.lawcheck/law.yaml', line: 2, message: "unknown key 'bogus' at the top of the law" }] });
    assert.throws(() => loadLaw(root), (error: unknown) => error instanceof Stop && error.errors[0]!.line === 2);
    write(root, '.lawcheck/law.yaml', 'lawcheck: 0.1.0\n');
    const ok = lawErrors(root);
    assert.ok('law' in ok && ok.law.types.length === 0);
    assert.equal(loadLaw(root).types.length, 0);
    assert.equal(linked(root, '.lawcheck/law.yaml'), false);
    assert.equal(linked(root, '.lawcheck/missing.yaml'), false);
  });
});

test('R-43: a law that is a link to another file is law-invalid, and its message shows none of the text of that file', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  await inTemp(async (dir) => {
    const root = join(dir, 'root');
    mkdirSync(join(root, '.lawcheck'), { recursive: true });
    write(dir, 'elsewhere.yaml', 'lawcheck: 0.1.0\nbogus: 1\n');
    symlinkSync(join(dir, 'elsewhere.yaml'), join(root, '.lawcheck/law.yaml'));
    assert.equal(linked(root, '.lawcheck/law.yaml'), true);
    assert.deepEqual(lawErrors(root), {
      errors: [{ code: 'law-invalid', file: '.lawcheck/law.yaml', line: null, message: '.lawcheck/law.yaml is read through a symbolic link and is not valid; the message of a linked file shows none of its text' }],
    });
  });
});

test('R-43: the config that is too large or does not parse is an error of its own, and a reviewer in it is made so its keys are hidden', async () => {
  await inTemp(async (dir) => {
    const root = join(dir, 'root');
    write(root, '.lawcheck/law.yaml', 'lawcheck: 0.1.0\n');
    assert.ok('config' in configErrors(root));
    write(root, '.lawcheck/config.yaml', `#${'x'.repeat(1024 * 1024)}\n`);
    assert.deepEqual(configErrors(root), {
      errors: [{ code: 'file-too-large', file: '.lawcheck/config.yaml', line: null, message: 'the file holds 1,048,578 bytes, more than the 1 MiB the config may hold', next: 'ask the user to make .lawcheck/config.yaml smaller than 1 MiB, then run lawcheck check' }],
    });
    write(root, '.lawcheck/config.yaml', 'bogus: 1\n');
    assert.deepEqual(configErrors(root), { errors: [{ code: 'config-invalid', file: '.lawcheck/config.yaml', line: 1, message: "unknown key 'bogus' at the top of the config" }] });
    assert.throws(() => loadConfig(root), (error: unknown) => error instanceof Stop && error.errors[0]!.code === 'config-invalid');
    write(root, '.lawcheck/config.yaml', 'runner: npx\n');
    assert.equal(loadConfig(root).provider, null);
    useKeys({ OPENAI_API_KEY: 'sk-config-key-123456' });
    assert.equal(hide('see sk-config-key-123456'), 'see sk-config-key-123456');
    write(root, '.lawcheck/config.yaml', 'reviewer:\n  provider: openai\n  model: m\n');
    assert.ok('config' in configErrors(root));
    assert.equal(hide('see sk-config-key-123456'), 'see [key]');
    useKeys({});
  });
});

test('R-43: a config that is a link to another file is config-invalid, and its message shows none of the text of that file', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  await inTemp(async (dir) => {
    const root = join(dir, 'root');
    write(root, '.lawcheck/law.yaml', 'lawcheck: 0.1.0\n');
    write(dir, 'elsewhere.yaml', 'bogus: 1\n');
    symlinkSync(join(dir, 'elsewhere.yaml'), join(root, '.lawcheck/config.yaml'));
    assert.deepEqual(configErrors(root), {
      errors: [{ code: 'config-invalid', file: '.lawcheck/config.yaml', line: null, message: '.lawcheck/config.yaml is read through a symbolic link and is not valid; the message of a linked file shows none of its text' }],
    });
  });
});

test('R-43: the rule files of a repository are the files git lists, and a rule file that cannot be read is named, with the errors of the law first', async () => {
  const law = (extra: string) => `lawcheck: 0.1.0\nrules:\n  r1:\n    why: x\n${extra}types:\n  t:\n    paths: ["src/**"]\n`;
  await inTemp(async (dir) => {
    const good = newRepository(join(dir, 'good'), { '.lawcheck/law.yaml': law(''), '.lawcheck/rules/r1.mjs': 'export function check() { return []; }\n', 'src/a.ts': 'x\n' });
    const loaded = ruleFileErrors(good, loadLaw(good));
    assert.deepEqual(loaded.errors, []);
    assert.deepEqual([...loaded.kinds.scripts], ['r1']);
    assert.ok(loaded.files.includes('src/a.ts') && loaded.listed.has('src/a.ts'));
    assert.equal(loadRuleFiles(good, loadLaw(good)).files.length, loaded.files.length);
    const missing = newRepository(join(dir, 'missing'), { '.lawcheck/law.yaml': law(''), 'src/a.ts': 'x\n' });
    const absent = ruleFileErrors(missing, loadLaw(missing));
    assert.deepEqual(absent.errors.map((e) => e.code), ['rule-missing-file']);
    assert.throws(() => loadRuleFiles(missing, loadLaw(missing)), (error: unknown) => error instanceof Stop && error.errors[0]!.code === 'rule-missing-file');
    assert.throws(() => loadRuleFiles(missing, loadLaw(missing), false), (error: unknown) => error instanceof Stop && error.errors[0]!.code === 'rule-missing-file');
    if (platformSkip('an unreadable file') !== null) return;
    const unreadable = newRepository(join(dir, 'unreadable'), { '.lawcheck/law.yaml': law('    context: ["docs/x.md"]\n'), '.lawcheck/rules/r1.md': 'Check.\n', 'src/a.ts': 'x\n', 'docs/x.md': 'x\n' });
    const denied = join(unreadable, 'docs/x.md');
    chmodSync(denied, 0o000);
    try {
      const blocked = ruleFileErrors(unreadable, loadLaw(unreadable));
      assert.deepEqual(blocked.kinds.errors, []);
      assert.deepEqual(blocked.errors.map((e) => [e.code, e.file, e.message]), [['file-unreadable', 'docs/x.md', 'the file cannot be read (EACCES)']]);
      assert.throws(() => loadRuleFiles(unreadable, loadLaw(unreadable)), (error: unknown) => error instanceof Stop && error.errors[0]!.file === 'docs/x.md');
      assert.equal(loadRuleFiles(unreadable, loadLaw(unreadable), false).kinds.unreadable.length, 1);
      const both = newRepository(join(dir, 'both'), { '.lawcheck/law.yaml': law('    context: ["docs/x.md", "docs/none.md"]\n'), '.lawcheck/rules/r1.md': 'Check.\n', 'src/a.ts': 'x\n', 'docs/x.md': 'x\n' });
      chmodSync(join(both, 'docs/x.md'), 0o000);
      assert.deepEqual(ruleFileErrors(both, loadLaw(both)).errors.map((e) => e.code), ['law-invalid']);
      assert.throws(() => loadRuleFiles(both, loadLaw(both), false), (error: unknown) => error instanceof Stop && error.errors[0]!.code === 'law-invalid');
      chmodSync(join(both, 'docs/x.md'), 0o644);
    } finally {
      chmodSync(denied, 0o644);
    }
  });
});
