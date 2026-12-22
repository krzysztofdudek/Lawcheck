import type { KeyObject } from 'node:crypto';
import { closeSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { readFailure } from '../../core/report/errors.js';
import { VERDICTS } from '../../core/report/paths.js';
import { VerdictsUnreadable } from '../../core/doors/verdicts.js';
import { readVerdictLine, verdictLines } from './lines.js';
import type { VerdictLine } from './lines.js';
import { textOrNull } from './local-folder.js';
import { isSignedBy, verifyingKey } from './signatures.js';

type Signature = NonNullable<VerdictLine['signature']>;

export class Passes {
  private readonly counted = new Map<string, boolean>();
  private readonly keys = new Map<string, KeyObject | null>();

  constructor(
    private readonly held: Map<string, Signature[]>,
    private readonly signers: ReadonlyMap<string, string> | null,
  ) {}

  has(pair: string): boolean {
    const signatures = this.held.get(pair);
    if (signatures === undefined) return false;
    if (this.signers === null) return true;
    let known = this.counted.get(pair);
    if (known === undefined) {
      known = signatures.some((signature) => this.verifies(pair, signature));
      this.counted.set(pair, known);
    }
    return known;
  }

  uncounted(pair: string): boolean {
    return this.held.has(pair) && !this.has(pair);
  }

  private verifies(pair: string, { name, text }: Signature): boolean {
    const key = this.keyOf(name);
    return key !== null && isSignedBy(pair, text, key);
  }

  private keyOf(name: string): KeyObject | null {
    let key = this.keys.get(name);
    if (key === undefined) {
      const text = this.signers!.get(name);
      key = text === undefined ? null : verifyingKey(text);
      this.keys.set(name, key);
    }
    return key;
  }
}

export function readVerdicts(root: string): Set<string> {
  try {
    return new Set(verdictLines(textOrNull(join(root, VERDICTS)) ?? ''));
  } catch (error) {
    throw new VerdictsUnreadable(readFailure(error));
  }
}

export function readPasses(root: string, signers: ReadonlyMap<string, string> | null): Passes {
  const held = new Map<string, Signature[]>();
  for (const line of readVerdicts(root)) {
    const { pair, signature } = readVerdictLine(line)!;
    const signatures = held.get(pair) ?? [];
    if (signature !== null) signatures.push(signature);
    held.set(pair, signatures);
  }
  return new Passes(held, signers);
}

function eachLine(fd: number, take: (line: string) => void): void {
  const chunk = Buffer.allocUnsafe(1 << 20);
  let rest = '';
  for (let n = readSync(fd, chunk, 0, chunk.length, null); n > 0; n = readSync(fd, chunk, 0, chunk.length, null)) {
    const lines = (rest + chunk.toString('utf8', 0, n)).split('\n');
    rest = lines.pop()!;
    for (const line of lines) take(line);
  }
  if (rest !== '') take(rest);
}

// It counts a file past the limit of a text file too, which no other read takes, so it never holds the whole file.
export function countPasses(root: string, needed: Set<string>): { held: number; needed: number } {
  const counted = { held: 0, needed: 0 };
  let fd: number;
  try {
    fd = openSync(join(root, VERDICTS), 'r');
  } catch {
    // A repository that was never reviewed has no verdicts file yet, and that is no fault of the run.
    return counted;
  }
  try {
    eachLine(fd, (line) => {
      const read = readVerdictLine(line);
      if (read === null) return;
      counted.held++;
      if (needed.has(read.pair)) counted.needed++;
    });
  } finally {
    closeSync(fd);
  }
  return counted;
}
