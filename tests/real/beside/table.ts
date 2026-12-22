import type { Row } from './judge.ts';
import type { Section } from './parts.ts';

const HEAD = { what: '', old: 'old', candidate: 'candidate', times: 'times', verdict: '' };
type Cells = Record<keyof typeof HEAD, string>;

const cells = ({ times, ...row }: Row): Cells => ({ ...row, times: times === null ? '' : times.toFixed(2) });

export function report(sections: Section[], notes: string[] = []): string {
  const all = [HEAD, ...sections.flatMap(({ rows }) => rows.map(cells))];
  const width = (key: keyof Cells) => Math.max(...all.map((row) => row[key].length));
  const line = (row: Cells) => `  ${row.what.padEnd(width('what'))}  ${row.old.padStart(width('old'))}  ${row.candidate.padStart(width('candidate'))}  ${row.times.padStart(width('times'))}  ${row.verdict}`.trimEnd();
  const blocks = sections.map(({ title, rows, problems, notes }) =>
    [title, line(HEAD), ...rows.map((row) => line(cells(row))), ...problems.map((text) => `  RED   ${text}`), ...notes.map((text) => `  note  ${text}`)].join('\n'),
  );
  const red = sections.flatMap(({ problems }) => problems).length;
  return [...blocks, ...notes.map((text) => `note  ${text}`), red === 0 ? 'PASS' : `FAIL  ${red} red`].join('\n\n');
}
