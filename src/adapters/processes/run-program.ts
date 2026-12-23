import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type { GitReply, GitRequest } from '../../protocol/git-requests.js';

const OUTPUT_BYTES = 1 << 30;

type Streams = ['ignore' | 'pipe', 'pipe', 'pipe'];

function streamsOf(request: GitRequest): Streams {
  return [request.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'];
}

function failureOf(error: Error): { code: string | null; message: string } {
  return { code: (error as NodeJS.ErrnoException).code ?? null, message: error.message };
}

function replyOfRefusal(error: Error): GitReply {
  return { error: failureOf(error), status: null, signal: null, stdout: new Uint8Array(), stderr: new Uint8Array() };
}

export function runAndWait(request: GitRequest): GitReply {
  const { program, args, root, env, input } = request;
  const result = spawnSync(program, args, { cwd: root, env, input, maxBuffer: OUTPUT_BYTES, stdio: streamsOf(request) });
  const { status, signal, stdout, stderr } = result;
  const error = result.error ? failureOf(result.error) : null;
  return { error, status, signal, stdout: stdout ?? new Uint8Array(), stderr: stderr ?? new Uint8Array() };
}

// Programs that run while their thread goes on, so that a signal can end them.
export class Runs {
  private readonly running = new Set<ChildProcess>();

  start(request: GitRequest, done: (reply: GitReply) => void): void {
    let child: ChildProcess;
    try {
      child = spawn(request.program, request.args, { cwd: request.root, env: request.env, stdio: streamsOf(request) });
    } catch (error) {
      // spawn throws some refusals of the system, E2BIG among them, where spawnSync returns them.
      done(replyOfRefusal(error as Error));
      return;
    }
    // With no file handle left, spawn gives a child with no streams, and that child never closes.
    if (!child.stdout || !child.stderr) {
      child.once('error', (error) => done(replyOfRefusal(error)));
      return;
    }
    this.running.add(child);
    if (request.input !== undefined) {
      // A program that ends before it reads all its input closes the pipe; its status says why.
      child.stdin!.on('error', () => {});
      child.stdin!.end(request.input);
    }
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    let failed: GitReply['error'] = null;
    const collect = (into: Buffer[]) => (chunk: Buffer) => {
      size += chunk.length;
      if (size > OUTPUT_BYTES && failed === null) {
        failed = { code: 'ENOBUFS', message: 'git printed more than 1 GiB' };
        child.kill('SIGKILL');
      }
      if (failed === null) into.push(chunk);
    };
    child.stdout.on('data', collect(out));
    child.stderr.on('data', collect(err));
    child.on('error', (error) => {
      failed ??= failureOf(error);
    });
    child.on('close', (status, signal) => {
      this.running.delete(child);
      done({ error: failed, status, signal, stdout: new Uint8Array(Buffer.concat(out)), stderr: new Uint8Array(Buffer.concat(err)) });
    });
  }

  // A program that git started, such as a filter, lives on when git is killed, and its hold on git's pipes would hold this process too.
  end(): void {
    for (const child of this.running) {
      child.kill('SIGKILL');
      for (const pipe of child.stdio) pipe?.destroy();
    }
  }
}
