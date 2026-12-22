import { randomBytes } from 'node:crypto';
import { renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FILE_TEXT_BYTES } from '../../core/report/limits.js';
import { ATTRIBUTES, LOCAL, VERDICTS } from '../../core/report/paths.js';
import type { AnswerFinding } from '../../core/review/answer.js';
import type { Hide } from '../../core/review/masking.js';
import { Unwritable } from '../../core/doors/disk.js';
import { VerdictsFull } from '../../core/doors/verdicts.js';
import { writing } from './errors.js';
import { dropFailure, keepFailure, makeFailures } from './failures.js';
import { verdictLines } from './lines.js';
import { ensureLocal, removeLeftovers, textOrNull } from './local-folder.js';
import { locked } from './lock.js';
import { SIGNATURE_CHARS, signPass } from './signatures.js';
import type { Signer } from '../../core/doors/verdicts.js';

const UNION = 'verdicts merge=union';

function notDirectory(root: string, path: string): void {
  let directory = false;
  try {
    directory = statSync(join(root, path)).isDirectory();
  } catch {
    // Nothing stands at the path, so the write may make it.
    return;
  }
  if (directory) throw new Unwritable(path, 'EISDIR');
}

function sizeOrZero(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    // A file that is not there yet holds nothing.
    return 0;
  }
}

function ownName(local: string, kind: 'verdicts' | 'probe'): string {
  return join(local, `${kind}-${process.pid}-${randomBytes(6).toString('hex')}`);
}

function writeAttributes(root: string): void {
  const path = join(root, ATTRIBUTES);
  const text = textOrNull(path);
  if (text !== null && text.split('\n').some((line) => line.replace(/\r$/, '') === UNION)) return;
  const prefix = text === null || text === '' || text.endsWith('\n') ? (text ?? '') : text + '\n';
  writeFileSync(path, prefix + UNION + '\n');
}

export class VerdictWriter {
  private queue: Promise<unknown> = Promise.resolve();
  added = 0;

  constructor(
    private readonly root: string,
    private readonly hide: Hide,
    private readonly signer: Signer | null = null,
  ) {}

  // Every place a review writes is tried before the first call, so a run that cannot record an answer pays for none.
  // A verdicts file past the limit of a text file could be written but never read again, so the passes this run may add are counted before its first call.
  ready(rules: string[] = []): void {
    const signature = this.signer === null ? 0 : 1 + this.signer.name.length + 1 + SIGNATURE_CHARS;
    let size = sizeOrZero(join(this.root, VERDICTS));
    for (const rule of rules) size += 32 + 1 + rule.length + signature + 1;
    if (size > FILE_TEXT_BYTES) throw new VerdictsFull();
    const local = ensureLocal(this.root);
    removeLeftovers(local);
    const probe = ownName(local, 'probe');
    writing(LOCAL, () => {
      writeFileSync(probe, '');
      rmSync(probe);
    });
    makeFailures(this.root);
    locked(local, () => undefined);
    notDirectory(this.root, VERDICTS);
    notDirectory(this.root, ATTRIBUTES);
  }

  pass(key: string, rule: string): Promise<void> {
    return this.enqueue(() => {
      const local = ensureLocal(this.root);
      locked(local, () => this.add(local, this.lineOf(`${key} ${rule}`)));
      dropFailure(this.root, key);
    });
  }

  failure(key: string, rule: string, findings: AnswerFinding[]): Promise<void> {
    return this.enqueue(() => {
      ensureLocal(this.root);
      keepFailure(this.root, key, rule, findings.map((finding) => ({ ...finding, message: this.hide(finding.message) })));
    });
  }

  done(): Promise<unknown> {
    return this.queue;
  }

  private lineOf(pair: string): string {
    return this.signer === null ? pair : `${pair} ${this.signer.name} ${signPass(pair, this.signer)}`;
  }

  private add(local: string, line: string): void {
    const path = join(this.root, VERDICTS);
    const lines = new Set(verdictLines(writing(VERDICTS, () => textOrNull(path)) ?? ''));
    if (!lines.has(line)) this.added++;
    lines.add(line);
    const text = [...lines].sort().map((entry) => entry + '\n').join('');
    if (Buffer.byteLength(text) > FILE_TEXT_BYTES) throw new VerdictsFull();
    const temporary = ownName(local, 'verdicts');
    writing(LOCAL, () => writeFileSync(temporary, text));
    writing(VERDICTS, () => renameSync(temporary, path));
    writing(ATTRIBUTES, () => writeAttributes(this.root));
  }

  private enqueue(work: () => void): Promise<void> {
    const next = this.queue.then(work);
    // A failed write fails only its own caller, through next, and the writes after it still run.
    this.queue = next.catch(() => undefined);
    return next;
  }
}
