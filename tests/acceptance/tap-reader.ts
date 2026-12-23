import assert from 'node:assert/strict';
import { parse } from 'yaml';

export interface Point {
  ok: boolean;
  name: string;
  directive: { kind: 'TODO' | 'SKIP'; reason: string } | null;
  yaml: { message: string; findings: string[]; more?: number } | null;
}

export interface Tap {
  points: Point[];
  bail: string | null;
}

const unescaped = (text: string): string => text.replace(/\\([\\#])/g, '$1');

// A line is taken only whole: a # or a \ without its escape fails, and so does any line TAP 14 does not give here.
const POINT = /^(ok|not ok) (\d+) - ((?:\\[\\#]|[^\\#])+?)(?: # (TODO|SKIP) ((?:\\[\\#]|[^\\#])+))?$/;

function yamlOf(lines: string[], at: number): { yaml: Point['yaml']; next: number } {
  if (lines[at] !== '  ---') return { yaml: null, next: at };
  const end = lines.indexOf('  ...', at);
  assert.ok(end > at, 'a YAML block has its end');
  const inside = lines.slice(at + 1, end);
  for (const line of inside) assert.ok(line.startsWith('  '), `a line of a block is indented: ${line}`);
  return { yaml: parse(inside.map((line) => line.slice(2)).join('\n'), { strict: true, uniqueKeys: true }) as Point['yaml'], next: end + 1 };
}

export function readTap(output: string): Tap {
  assert.ok(output.endsWith('\n'));
  assert.doesNotMatch(output, /[\r\t\u2028\u2029\ufffe\uffff]/);
  const lines = output.slice(0, -1).split('\n');
  assert.equal(lines[0], 'TAP version 14');
  const bail = /^Bail out! ((?:\\[\\#]|[^\\#])+)$/.exec(lines[1] ?? '');
  if (bail !== null) {
    assert.equal(lines.length, 2, 'nothing stands beside a bail out');
    return { points: [], bail: unescaped(bail[1]!) };
  }
  const plan = /^1\.\.(\d+)$/.exec(lines[1] ?? '');
  assert.ok(plan, `the plan: ${lines[1]}`);
  const points: Point[] = [];
  for (let at = 2; at < lines.length; ) {
    const match = POINT.exec(lines[at]!);
    assert.ok(match, `a test point: ${lines[at]}`);
    assert.equal(Number(match[2]), points.length + 1);
    const { yaml, next } = yamlOf(lines, at + 1);
    const directive = match[4] === undefined ? null : { kind: match[4] as 'TODO' | 'SKIP', reason: unescaped(match[5]!) };
    points.push({ ok: match[1] === 'ok', name: unescaped(match[3]!), directive, yaml });
    at = next;
  }
  assert.equal(points.length, Number(plan[1]), 'as many points as the plan says');
  return { points, bail: null };
}

export const fails = ({ points }: Tap): Point[] => points.filter(({ ok, directive }) => !ok && directive === null);

export const lineOf = (output: string, name: string): string | undefined => output.split('\n').find((line) => new RegExp(`^(not )?ok \\d+ - ${name}( |$)`).test(line));
