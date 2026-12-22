import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { COMMIT_GROUPS, NIGHTLY_GROUPS, setFiles } from '../harness/sets.ts';
import { INVARIANTS } from '../harness/invariants.ts';
import { leadingTestNumbers } from '../guard/names.ts';
import { leadsWithSource, scanTests, type TestName } from './test-scan.ts';

export interface Row {
  number: number;
  spec: string;
}

export interface Invariant {
  id: string;
  spec: string;
}

export interface TextFile {
  path: string;
  text: string;
}

export interface Inputs {
  specs: TextFile[];
  docs: TextFile[];
  questions: string;
  sections: string;
  tests: TextFile[];
  sectionOnly: number;
  harness: string[];
}

export function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

export function rawFirstCell(line: string): string {
  const match = /^\|\s*([^|]*?)\s*\|/.exec(line);
  return match === null ? '' : match[1]!;
}

export function firstCell(line: string): string {
  return rawFirstCell(line).replace(/^`(.*)`$/, '$1');
}

export interface Table {
  start: number;
  header: string;
  rows: string[];
}

export function outsideFences(text: string): { line: string; number: number }[] {
  const out: { line: string; number: number }[] = [];
  let fenced = false;
  text.split('\n').forEach((line, index) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    else if (!fenced) out.push({ line, number: index + 1 });
  });
  return out;
}

export function tablesOf(text: string): Table[] {
  const tables: Table[] = [];
  let open: Table | null = null;
  for (const found of outsideFences(text)) {
    const { number } = found;
    const line = found.line.trimStart();
    if (!line.startsWith('|')) {
      open = null;
    } else if (open === null) {
      open = { start: number, header: line, rows: [] };
      tables.push(open);
    } else if (!/^\|[\s:|-]+\|$/.test(line)) {
      open.rows.push(line);
    }
  }
  return tables;
}

const NUMBER_HEADERS = new Set(['#', 'id', 'no', 'nr', 'row']);

export function rowsOf(file: TextFile): { rows: Row[]; problems: string[] } {
  const rows: Row[] = [];
  const problems: string[] = [];
  for (const table of tablesOf(file.text)) {
    const head = rawFirstCell(table.header);
    if (/^\d+$/.test(head) || /^I-/.test(head)) {
      problems.push(`${file.path}: the row "${head}" at line ${table.start} stands in a table with no header: a blank line before it splits its table`);
      continue;
    }
    const firsts = table.rows.map(rawFirstCell);
    const integers = firsts.filter((c) => /^\d+$/.test(c)).length;
    if (NUMBER_HEADERS.has(head.toLowerCase())) {
      table.rows.forEach((_, i) => {
        if (/^\d+$/.test(firsts[i]!)) rows.push({ number: Number(firsts[i]), spec: file.path });
        else if (!/^I-[a-z]+-\d+$/.test(firsts[i]!)) problems.push(`${file.path}: a row of the table "${head}" at line ${table.start} starts with "${firsts[i]}", which is neither a plain integer nor an invariant id`);
      });
      if (integers > 0 && integers < firsts.length && firsts.some((c) => /^I-[a-z]+-\d+$/.test(c))) problems.push(`${file.path}: the table "${head}" at line ${table.start} mixes numbered rows and invariant ids`);
    } else if (firsts.length >= 1 && integers === firsts.length) {
      problems.push(`${file.path}: the table at line ${table.start} has only numbers in its first column under the header "${head}", which no numbered table takes; a numbered table has the header # (or id, no, nr, row), and the first column of a table of design/promises.md holds promise ids`);
    } else if (integers > 0 && integers < firsts.length) {
      problems.push(`${file.path}: the first column of the table at line ${table.start} mixes numbers and other text`);
    }
  }
  return { rows, problems };
}

export function invariantsOf(file: TextFile): { invariants: Invariant[]; problems: string[] } {
  const invariants: Invariant[] = [];
  const problems: string[] = [];
  for (const table of tablesOf(file.text)) {
    if (firstCell(table.header).startsWith('I-')) problems.push(`${file.path}: the invariant "${firstCell(table.header)}" at line ${table.start} stands in a table with no header: a blank line before it splits its table`);
    for (const row of table.rows) {
      const cell = firstCell(row);
      if (!cell.startsWith('I-')) continue;
      if (/^I-[a-z]+-\d+$/.test(cell)) invariants.push({ id: cell, spec: file.path });
      else problems.push(`${file.path}: "${cell}" starts like an invariant id and is not one (I-<name>-<number>, name in lower case letters)`);
    }
  }
  return { invariants, problems };
}

export function testFilesOfRunner(repo: URL): TextFile[] {
  const dirs = [...new Set([...Object.values(COMMIT_GROUPS).flat(), ...Object.values(NIGHTLY_GROUPS).flat()])];
  const paths = [...setFiles('commit', dirs), ...setFiles('nightly', dirs)];
  return paths.map((path) => ({ path, text: readFileSync(new URL(path, repo), 'utf8') })).sort((a, b) => (a.path < b.path ? -1 : 1));
}

function markdownUnder(root: URL, prefix: string): TextFile[] {
  const out: TextFile[] = [];
  const walk = (dir: URL, at: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(new URL(`${entry.name}/`, dir), `${at}${entry.name}/`);
      else if (entry.name.endsWith('.md')) out.push({ path: `${at}${entry.name}`, text: readFileSync(new URL(entry.name, dir), 'utf8') });
    }
  };
  if (existsSync(root)) walk(root, prefix);
  return out.sort((a, b) => (a.path < b.path ? -1 : 1));
}

export function loadInputs(repo: URL, sectionOnly: number): Inputs {
  return {
    specs: [{ path: 'design/promises.md', text: readFileSync(new URL('design/promises.md', repo), 'utf8') }],
    docs: markdownUnder(new URL('docs/', repo), 'docs/'),
    questions: readFileSync(new URL('design/decisions.md', repo), 'utf8'),
    sections: readFileSync(new URL('tests/README.md', repo), 'utf8'),
    tests: testFilesOfRunner(repo),
    sectionOnly,
    harness: Object.keys(INVARIANTS),
  };
}

export interface SharedNumber {
  number: number;
  file: string;
}

export function sharedNumbers(tests: TextFile[]): SharedNumber[] {
  const files = new Map<number, Set<string>>();
  for (const file of tests) {
    if (file.path.startsWith('tests/unit/')) continue;
    for (const { name } of scanTests(file.path, file.text).tests) {
      for (const n of leadingTestNumbers(name)) files.set(Number(n), (files.get(Number(n)) ?? new Set()).add(file.path));
    }
  }
  return [...files]
    .filter(([, of]) => of.size > 1)
    .flatMap(([number, of]) => [...of].map((file) => ({ number, file })))
    .sort((a, b) => a.number - b.number || (a.file < b.file ? -1 : 1));
}

export function sharedNumberProblems(tests: TextFile[], listed: SharedNumber[]): string[] {
  const key = (e: SharedNumber): string => `${e.number} ${e.file}`;
  const now = sharedNumbers(tests);
  const known = new Set(listed.map(key));
  const current = new Set(now.map(key));
  const problems: string[] = [];
  for (const e of now) {
    if (!known.has(key(e))) problems.push(`test ${e.number} leads names in ${e.file} and in ${now.filter((o) => o.number === e.number && o.file !== e.file).map((o) => o.file).join(', ')}; a new acceptance test takes a number no test uses yet`);
  }
  for (const e of listed) {
    if (!current.has(key(e))) problems.push(`tests/contract/shared-numbers.json lists test ${e.number} in ${e.file}, where it is no longer shared: remove the entry`);
  }
  return problems;
}

const SOURCE = {
  invariant: /\bI-[a-z]+-\d+\b/g,
  harness: /(?<![\w-])harness-(?:\d+|count)(?![\w-])/g,
  finding: /\b(?:S\d+-\d+|U-\d+|R-\d+|T[1-8])\b/g,
  section: /\b([a-z][a-z/-]*) §([\w.]+)/g,
  question: /\bquestion (\d+)\b/g,
};

export function sourcesOf(name: string): { rows: number[]; invariants: string[]; harness: string[]; findings: string[]; sections: [string, string][]; questions: number[] } {
  return {
    rows: leadsWithSource(name) ? leadingTestNumbers(name).map(Number) : [],
    invariants: name.match(SOURCE.invariant) ?? [],
    harness: name.match(SOURCE.harness) ?? [],
    findings: name.match(SOURCE.finding) ?? [],
    sections: [...name.matchAll(SOURCE.section)].map((m) => [m[1]!, m[2]!]),
    questions: [...name.matchAll(SOURCE.question)].map((m) => Number(m[1])),
  };
}

export function questionNumbers(questions: string): Set<number> {
  return new Set([...questions.matchAll(/^## (\d+)\./gm)].map((m) => Number(m[1])));
}

// The section labels of the first design, as the table of tests/README.md lists them: its first column, `<slice> §<n>`.
export function sectionLabels(readme: string): Set<string> {
  const out = new Set<string>();
  for (const table of tablesOf(readme)) for (const row of table.rows) {
    const label = /^([a-z][a-z/-]*) §([\w.]+)$/.exec(firstCell(row));
    if (label) out.add(`${label[1]} §${label[2]}`);
  }
  return out;
}

// Decision 96 of design/decisions.md: decisions 95 and 160 say that no feature of the tool describes what their tests check, the suite's own machinery and the repository's own law, so no test number, promise or finding can carry those tests: one that cites only its entry, in the files of that machinery, is outside the count of tests that cite only a section.
export const NO_ROW_QUESTIONS: Record<number, RegExp> = { 95: /^tests\/(contract|guard|sabotage)\//, 160: /^tests\/acceptance\/self-law[\w-]*\.test\.ts$/ };

function allInvariants(input: Inputs, problems: string[]): Invariant[] {
  const invariants: Invariant[] = [];
  for (const file of [...input.specs, ...input.docs]) {
    const read = invariantsOf(file);
    invariants.push(...read.invariants);
    problems.push(...read.problems);
  }
  return invariants;
}

function allTests(input: Inputs, problems: string[]): TestName[] {
  const tests: TestName[] = [];
  for (const file of input.tests) {
    const scanned = scanTests(file.path, file.text);
    tests.push(...scanned.tests);
    problems.push(...scanned.problems);
  }
  return tests;
}

function twice<T>(items: T[], key: (item: T) => string, problem: (item: T) => string): string[] {
  const seen = new Set<string>();
  const problems: string[] = [];
  for (const item of items) {
    if (seen.has(key(item))) problems.push(problem(item));
    seen.add(key(item));
  }
  return problems;
}

interface Known {
  invariantIds: Set<string>;
  harness: string[];
  sections: Set<string>;
  questions: Set<number>;
  named: Set<string>;
  problems: string[];
}

// How many sources of the name are known, and how many of those are strong: a test number, a finding, a promise or a harness invariant.
function knownSources(k: Known, source: ReturnType<typeof sourcesOf>, where: string): { known: number; strong: number } {
  let strong = source.rows.length + source.findings.length;
  for (const id of source.invariants) {
    k.named.add(id);
    if (k.invariantIds.has(id)) strong++;
    else k.problems.push(`${where} names invariant ${id}, which no promise table of design/promises.md or docs/ holds`);
  }
  for (const id of source.harness) {
    k.named.add(id);
    if (k.harness.includes(id)) strong++;
    else k.problems.push(`${where} names ${id}, which is no invariant of tests/harness/invariants.ts`);
  }
  let known = strong;
  for (const [stem, section] of source.sections) {
    if (k.sections.has(`${stem} §${section}`)) known++;
    else k.problems.push(`${where} names ${stem} §${section}, which the table of tests/README.md does not list`);
  }
  for (const number of source.questions) {
    if (k.questions.has(number)) known++;
    else k.problems.push(`${where} names question ${number}, which is not in design/decisions.md`);
  }
  return { known, strong };
}

function sectionOnlyTest(k: Known, { file, name }: TestName): boolean {
  const source = sourcesOf(name);
  const where = `${file}: "${name}"`;
  const { known, strong } = knownSources(k, source, where);
  if (known === 0) k.problems.push(`${where} names no source: a test number, a promise id, a finding id, a section or a decision`);
  else if (!leadsWithSource(name)) k.problems.push(`${where} does not lead with its source`);
  const noRow = source.sections.length === 0 && source.questions.length > 0 && source.questions.every((q) => NO_ROW_QUESTIONS[q]?.test(file) === true);
  return known > 0 && strong === 0 && !noRow;
}

function ratchetProblems(sectionOnly: number, allowed: number): string[] {
  if (sectionOnly > allowed) return [`${sectionOnly} tests cite only a section or a decision, and the ratchet allows ${allowed}: a new test names a test number, a promise id or a finding id`];
  if (sectionOnly < allowed) return [`${sectionOnly} tests cite only a section or a decision, and the ratchet still says ${allowed}: lower SECTION_ONLY_TESTS in tests/numbers.ts`];
  return [];
}

export function problemsOf(input: Inputs): string[] {
  const problems: string[] = [];
  for (const spec of input.specs) problems.push(...rowsOf(spec).problems);
  const invariants = allInvariants(input, problems);
  problems.push(...twice(invariants, (i) => i.id, (i) => `invariant ${i.id} is used twice (again in ${i.spec})`));
  const tests = allTests(input, problems);
  problems.push(...twice(tests, (t) => `${t.file}\n${t.name}`, (t) => `${t.file}: the name "${t.name}" is used by two tests of one file`));
  const k: Known = { invariantIds: new Set(invariants.map((i) => i.id)), harness: input.harness, sections: sectionLabels(input.sections), questions: questionNumbers(input.questions), named: new Set(), problems };
  const sectionOnly = tests.filter((t) => sectionOnlyTest(k, t)).length;
  for (const invariant of invariants) {
    if (!k.named.has(invariant.id)) problems.push(`invariant ${invariant.id} of ${invariant.spec} has no test with its id in the name`);
  }
  for (const id of input.harness) {
    if (!k.named.has(id)) problems.push(`harness invariant ${id} has no test with its id in the name`);
  }
  problems.push(...ratchetProblems(sectionOnly, input.sectionOnly));
  return problems;
}
