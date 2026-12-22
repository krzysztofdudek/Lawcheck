import { StringDecoder } from 'node:string_decoder';
import type { Start } from './scope.ts';
import { withoutTypeStrippingWarning } from './warnings.ts';

type Where = 'stdout' | 'stderr';

// What a run prints, kept as text and as bytes, with the waits of a test for a line it expects.
export class Streams {
  stdout = '';
  stderr = '';
  // When the run last printed anything, by the clock of the harness.
  last: number | null = null;
  readonly bytes: { stdout: Buffer[]; stderr: Buffer[] } = { stdout: [], stderr: [] };
  private readonly live = { stdout: new StringDecoder('utf8'), stderr: new StringDecoder('utf8') };
  private readonly waiting: { pattern: RegExp; where: Where; done: (m: RegExpExecArray) => void }[] = [];

  take(where: Where, chunk: Buffer): void {
    this.last = Date.now();
    this.bytes[where].push(chunk);
    this[where] += this.live[where].write(chunk);
    for (const w of [...this.waiting]) {
      const m = w.pattern.exec(w.where === 'stdout' ? this.stdout : this.stderr);
      if (m !== null) {
        this.waiting.splice(this.waiting.indexOf(w), 1);
        w.done(m);
      }
    }
  }

  wait(pattern: RegExp, where: Where): Promise<RegExpExecArray> {
    const m = pattern.exec(where === 'stdout' ? this.stdout : this.stderr);
    if (m !== null) return Promise.resolve(m);
    return new Promise((done) => this.waiting.push({ pattern, where, done }));
  }

  // The run ended: the last bytes are decoded, and a wait still open gets an empty match.
  end(start: Start, windows: boolean): void {
    this.stdout += this.live.stdout.end();
    this.stderr += this.live.stderr.end();
    if (start.kind === 'program' && start.argv[0]!.endsWith('.ts')) this.stderr = withoutTypeStrippingWarning(this.stderr);
    // PowerShell writes the lines of a program it runs with CRLF; the tool wrote LF, and only those bytes are its output.
    if (start.shell !== undefined && windows) {
      this.stdout = this.stdout.replace(/\r\n/g, '\n');
      this.stderr = this.stderr.replace(/\r\n/g, '\n');
    }
    for (const w of this.waiting.splice(0)) w.done(Object.assign([''], { index: -1, input: '' }) as RegExpExecArray);
  }
}
