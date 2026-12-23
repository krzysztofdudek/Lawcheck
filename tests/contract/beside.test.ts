import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { allowedFrom } from '../real/beside/allowed.ts';
import { introduced, packageIn, samePackage } from '../real/beside/builds.ts';
import { answerOf, besideEachOther, sameEachTime } from '../real/beside/judge.ts';
import { childTime, measure } from '../real/beside/measure.ts';
import type { Measured } from '../real/beside/measure.ts';
import { findsPlanted, largeOutput, PLANTED } from '../real/beside/parts.ts';
import { report } from '../real/beside/table.ts';
import { ROOT } from '../harness/sets.ts';

const MB = 1024 * 1024;
const finding = (file: string, line: number, code = 'no-console') => ({ code, rule: code, severity: 'warning', blocking: false, debt: true, file, line, type: 'library', message: 'writes to the terminal' });
const FOUND = [finding('src/a.ts', 1), finding('src/b.ts', 7)];
const document = (findings: object[]) => JSON.stringify({ schema: 'lawcheck-check/0', findings, unresolved: [] });

const measured = (changes: Partial<Measured> = {}): Measured => ({
  code: 0,
  late: false,
  stdout: document(FOUND),
  stderr: '',
  wallMs: 60_000,
  cpuMs: 80_000,
  peaks: { bin: 900 * MB, runner: 200 * MB, git: 16 * MB },
  together: 1200 * MB,
  starts: { git: 13, node: 2 },
  ...changes,
});

const beside = (changes: Partial<Measured>, allowed = [] as Parameters<typeof besideEachOther>[1]) => besideEachOther({ old: [measured(), measured()], candidate: [measured(changes), measured(changes)] }, allowed);

test('test 1620: the released version beside itself is no red and no note, and the report ends with PASS', () => {
  const judged = beside({});
  assert.deepEqual([judged.problems, judged.notes], [[], []]);
  assert.ok(judged.rows.every(({ verdict }) => verdict === 'ok'));
  assert.match(report([{ title: 'a part', ...judged }]), /\n\nPASS$/);
  assert.deepEqual(judged.rows.filter(({ what }) => what.startsWith('most memory')).map(({ what }) => what), ['most memory of Lawcheck itself', 'most memory of one rule runner', 'most memory of all at once']);
});

test('test 1621: a candidate that takes twice the time, the memory of one process or of all, or the programs is red, and one that takes less than twice is a note', () => {
  const cases: [Partial<Measured>, Partial<Measured>, RegExp][] = [
    [{ cpuMs: 160_000 }, { cpuMs: 159_000 }, /^processor time: 160\.0 s beside 80\.0 s, 2\.00 times as much$/],
    [{ wallMs: 120_000 }, { wallMs: 119_000 }, /^time on the clock: /],
    [{ peaks: { bin: 1800 * MB } }, { peaks: { bin: 1790 * MB } }, /^most memory of Lawcheck itself: 1,800 MB beside 900 MB/],
    [{ peaks: { bin: 900 * MB, runner: 400 * MB } }, { peaks: { bin: 900 * MB, runner: 390 * MB } }, /^most memory of one rule runner: /],
    [{ together: 2400 * MB }, { together: 2390 * MB }, /^most memory of all at once: /],
    [{ starts: { git: 28, node: 2 } }, { starts: { git: 14, node: 2 } }, /^programs started: 30 beside 15/],
  ];
  for (const [red, note, says] of cases) {
    const [first, ...others] = beside(red).problems;
    assert.match(first!, says);
    assert.deepEqual(others, []);
    const lighter = beside(note);
    assert.deepEqual(lighter.problems, [], JSON.stringify(note));
    assert.equal(lighter.notes.length, 1, JSON.stringify(note));
  }
  assert.match(report([{ title: 'a part', ...beside({ cpuMs: 160_000 }) }]), /RED[^]*\n\nFAIL {2}1 red$/);
});

test('test 1622: a finding the candidate loses or adds is red, unless the list names it with a line that the changelog holds', () => {
  const lost = { stdout: document(FOUND.slice(1)) };
  const added = { stdout: document([...FOUND, finding('src/c.ts', 2)]) };
  assert.match(beside(lost).problems[0]!, /^the candidate loses 1 findings that the changelog does not name: src\/a\.ts:1 {2}debt warning\[no-console\]/);
  assert.match(beside(added).problems[0]!, /^the candidate adds 1 findings/);
  const entry = { repository: 'guava', change: 'gone', finding: '^src/a\\.ts:1 ', changelog: '- The first line of a file is judged no more.' };
  const allowed = allowedFrom(JSON.stringify([entry]), `# Changelog\n${entry.changelog}\n## [0.1.0] - 2026-11-27\n`, '0.1.0');
  assert.deepEqual(beside(lost, allowed).problems, []);
  assert.deepEqual(beside(lost, allowed).notes, ['1 findings differ as the changelog says']);
  assert.equal(beside(added, allowed).problems.length, 1);
  assert.throws(() => allowedFrom(JSON.stringify([entry]), '# Changelog\n## [0.1.0]\n', '0.1.0'), /CHANGELOG\.md holds no line/);
  assert.throws(() => allowedFrom(JSON.stringify([{ ...entry, change: 'moved' }]), `${entry.changelog}\n## [0.1.0]\n`, '0.1.0'), /names repository, change/);
});

test('test 1623: a build that answers differently the second time, ends with an error, prints half a document or does not end is red', () => {
  assert.deepEqual(sameEachTime('it', [measured(), measured()]), []);
  assert.deepEqual(sameEachTime('it', [measured(), measured({ stdout: document([]) })]), ['it: run 2 answers differently from run 1']);
  const error = JSON.stringify({ schema: 'lawcheck-error/1', errors: [{ code: 'memory-too-large', message: 'the run passed its memory' }] });
  assert.deepEqual(sameEachTime('it', [measured(), measured({ code: 2, stdout: error })]), ['it, run 2: memory-too-large: the run passed its memory']);
  assert.match(sameEachTime('it', [measured({ stdout: document(FOUND).slice(0, -5) })])[0]!, /are no whole JSON document$/);
  assert.deepEqual(sameEachTime('it', [measured({ late: true, code: null })]), ['it, run 1: it did not end in the time it had']);
  assert.equal(beside({ code: 2, stdout: error }).problems.length, 2);
});

test('test 1624: under the heavy law a planted break that is not found and an output too small to try the pipe are red', () => {
  const planted = { ...finding(PLANTED.file, 9, PLANTED.code), severity: 'error', blocking: true, debt: false, message: `server may not use web (${PLANTED.target})` };
  assert.deepEqual(findsPlanted('every file', [measured({ code: 1, stdout: document([planted]) })], 9), []);
  for (const other of [[], [{ ...planted, line: 8 }], [{ ...planted, severity: 'warning', blocking: false }]]) {
    const code = other.some(({ blocking }) => blocking) ? 1 : 0;
    assert.equal(findsPlanted('every file', [measured({ code, stdout: document(other) })], 9).length, 1);
  }
  assert.equal(largeOutput([measured()]).length, 1);
  assert.deepEqual(largeOutput([measured({ code: 1, stdout: document([{ ...planted, why: 'x'.repeat(8 * MB) }]) })]), []);
});

const PROGRAM = `
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { Worker, isMainThread } from 'node:worker_threads';
if (isMainThread) {
  const held = Buffer.alloc(300 * 1024 * 1024, 1);
  spawnSync('git', ['--version']);
  execFileSync('git', ['--version']);
  await new Promise((done) => spawn('git', ['--version']).on('close', done));
  await new Promise((done) => new Worker(new URL(import.meta.url)).on('exit', done));
  const until = process.cpuUsage().user + 600_000;
  while (process.cpuUsage().user < until);
  process.stdout.write('x'.repeat(9_000_000) + held.length, () => process.exit(1));
} else spawnSync('git', ['--version']);
`;

test('test 1625: the measurement counts every program that a run starts, from its threads too, and reads its time, its memory and the whole of a large output', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'lawcheck-beside-test-'));
  try {
    const program = join(folder, 'program.mjs');
    writeFileSync(program, PROGRAM);
    const run = () => measure({ argv: [process.execPath, program], cwd: folder, limitMs: 15_000 });
    if (process.platform !== 'linux') return await assert.rejects(run(), /needs Linux/);
    const found = await run();
    assert.deepEqual([found.code, found.late, found.stderr, found.starts], [1, false, '', { git: 4 }]);
    assert.equal(found.stdout.length, 9_000_000 + String(300 * MB).length);
    assert.ok(found.cpuMs >= 600 && found.wallMs >= 600, `${found.cpuMs} ms, ${found.wallMs} ms`);
    assert.ok(found.peaks.program! >= 300 * MB && found.together >= 300 * MB, JSON.stringify(found.peaks));
    // A program that starts another one is counted once, also in the moment before the new one has become itself.
    assert.ok(found.together < 600 * MB, `${found.together}`);
    const hung = await measure({ argv: [process.execPath, '-e', 'setInterval(() => {}, 1000)'], cwd: folder, limitMs: 500 });
    assert.deepEqual([hung.late, hung.code], [true, null]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('test 1626: the time of the children is the second line of what the shell counts', () => {
  assert.equal(childTime('0m0.004s 0m0.002s\n1m2.500s 0m0.250s\n'), 62_750);
});

// The version that stands below the one of package.json: a commit that gives the next version its number still stands beside it. The check itself goes by the version it installed.
test('test 1627: the allowed differences of this checkout each stand in its changelog, above the version before its own', () => {
  const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
  const { version } = JSON.parse(read('package.json')) as { version: string };
  const versions = [...read('CHANGELOG.md').matchAll(/^## \[(\d[^\]]*)\]/gm)].map(([, name]) => name!);
  assert.ok(versions.includes(version));
  assert.ok(Array.isArray(allowedFrom(read('tests/real/beside/allowed-differences.json'), read('CHANGELOG.md'), versions[versions.indexOf(version) + 1]!)));
});

const BLOCKING = { ...finding('src/a.ts', 1), severity: 'error', blocking: true, debt: false };

test('test 1628: an exit code that the findings do not call for is red on either side and under the heavy law, also beside a difference that the changelog names', () => {
  const [red, green] = [document([BLOCKING, finding('src/b.ts', 7)]), document(FOUND)];
  assert.deepEqual([answerOf(measured({ code: 1, stdout: red })).error, answerOf(measured({ code: 0, stdout: green })).error], [null, null]);
  for (const [code, stdout, owed] of [[0, red, 1], [2, red, 1], [null, red, 1], [1, green, 0], [2, green, 0]] as const) {
    const wrong = `it ended with exit ${code}, and its findings call for exit ${owed}`;
    const run = measured({ code, stdout });
    assert.deepEqual(sameEachTime('every file', [run, run]), [`every file, run 1: ${wrong}`, `every file, run 2: ${wrong}`]);
    assert.ok(besideEachOther({ old: [run], candidate: [measured()] }, []).problems.includes(`the old version, run 1: ${wrong}`));
    assert.ok(besideEachOther({ old: [measured()], candidate: [run] }, []).problems.includes(`the candidate, run 1: ${wrong}`));
  }
  const allowed = [{ repository: 'guava', change: 'gone' as const, finding: '^src/b\\.ts:7 ', changelog: '- A line.' }];
  const judged = (code: number) => besideEachOther({ old: [measured({ code: 1, stdout: red })], candidate: [measured({ code, stdout: document([BLOCKING]) })] }, allowed).problems;
  assert.deepEqual(judged(1), []);
  assert.deepEqual(judged(0), ['the candidate, run 1: it ended with exit 0, and its findings call for exit 1']);
});

test('test 1629: a law under which the released version finds nothing is red, though both sides agree', () => {
  const [empty, found] = [measured({ stdout: document([]) }), measured()];
  const says = /^the old version finds nothing/;
  const both = besideEachOther({ old: [empty, empty], candidate: [empty, empty] }, []);
  assert.equal(both.problems.length, 1);
  assert.match(both.problems[0]!, says);
  assert.match(report([{ title: 'a part', ...both }]), /\n\nFAIL {2}1 red$/);
  assert.ok(besideEachOther({ old: [empty], candidate: [found] }, []).problems.some((text) => says.test(text)));
  assert.ok(!besideEachOther({ old: [found], candidate: [empty] }, []).problems.some((text) => says.test(text)));
});

test('test 1630: an allowed difference holds only while its line stands above the heading of the old version', () => {
  const line = '- The first line of a file is judged no more.';
  const list = JSON.stringify([{ repository: 'guava', change: 'gone', finding: '^src/a', changelog: line }]);
  const changelog = `# Changelog\n\n## [0.2.0] - 2026-12-30\n\n${line}\n\n## [0.1.0] - 2026-11-27\n\n- Old.\n\n## [0.1.0-alpha.6] - 2026-11-26\n`;
  for (const old of ['0.1.0', '0.1.0-alpha.6']) assert.equal(allowedFrom(list, changelog, old).length, 1, old);
  assert.throws(() => allowedFrom(list, changelog, '0.2.0'), /holds no line "- The first line of a file is judged no more\." above the heading of 0\.2\.0/);
  assert.throws(() => allowedFrom(list, changelog, '0.3.0'), /above the heading of 0\.3\.0/);
  assert.deepEqual(allowedFrom('[]', changelog, '0.3.0'), []);
});

test('test 1631: the report names the versions that were installed, and a note says when both packages hold the same files', () => {
  const folder = mkdtempSync(join(tmpdir(), 'lawcheck-beside-test-'));
  try {
    const [old, same, other] = ['old', 'same', 'other'].map((name) => join(folder, name));
    mkdirSync(join(old!, 'dist'), { recursive: true });
    writeFileSync(join(old!, 'package.json'), '{ "version": "0.1.0" }');
    writeFileSync(join(old!, 'dist', 'cli.js'), 'one');
    for (const copy of [same!, other!]) cpSync(old!, copy, { recursive: true });
    writeFileSync(join(other!, 'dist', 'cli.js'), 'two');
    const [released, twin, changed] = [old!, same!, other!].map(packageIn);
    assert.match(introduced(released!, changed!), /^old: 0\.1\.0 \(content [0-9a-f]{12}\), candidate: 0\.1\.0 \(content [0-9a-f]{12}\)$/);
    assert.deepEqual(samePackage(released!, changed!), []);
    const notes = samePackage(released!, twin!);
    assert.equal(notes.length, 1);
    assert.match(report([{ title: 'a part', ...beside({}) }], notes), /\n\nnote {2}the old version and the candidate are the same package, 0\.1\.0[^\n]*\n\nPASS$/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('test 2351: an error the candidate gives as debt passes with an entry for debt, and one that is lost, has other words or stands at another line does not', () => {
  const old = [measured({ code: 1, stdout: document([BLOCKING]) })];
  const debt = { ...BLOCKING, severity: 'warning', blocking: false, debt: true };
  const allowed = [{ repository: 'guava', change: 'debt' as const, finding: '^src/a\\.ts:1  error\\[no-console\\]', changelog: '- A line.' }];
  const judged = (found: object, list: typeof allowed) => besideEachOther({ old, candidate: [measured({ stdout: document([found]) })] }, list);
  assert.deepEqual([judged(debt, allowed).problems, judged(debt, allowed).notes], [[], ['2 findings differ as the changelog says']]);
  assert.equal(judged(debt, []).problems.length, 2);
  for (const other of [{ ...debt, message: 'other words' }, { ...debt, line: 2 }, { ...debt, code: 'no-todo' }]) assert.equal(judged(other, allowed).problems.length, 2, JSON.stringify(other));
  assert.match(besideEachOther({ old, candidate: [measured({ stdout: document([]) })] }, allowed).problems[0]!, /^the candidate loses 1 findings/);
});
