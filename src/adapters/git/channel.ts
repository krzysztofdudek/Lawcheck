import { receiveMessageOnPort } from 'node:worker_threads';
import type { MessagePort } from 'node:worker_threads';
import { readGitReply, readGitRequest } from '../../protocol/git-requests.js';
import type { GitReply, GitRequest } from '../../protocol/git-requests.js';
import { Runs } from '../processes/run-program.js';

export function askMainThread(port: MessagePort, flag: Int32Array, request: GitRequest): GitReply {
  Atomics.store(flag, 0, 0);
  port.postMessage(request);
  for (;;) {
    Atomics.wait(flag, 0, 0);
    const reply = receiveMessageOnPort(port);
    if (reply !== undefined) return readGitReply(reply.message);
    Atomics.store(flag, 0, 0);
  }
}

// Returns the gits that run, for the main thread to end at its exit.
export function serveGit(port: MessagePort, flag: SharedArrayBuffer): Runs {
  const cell = new Int32Array(flag);
  const runs = new Runs();
  port.on('message', (message: unknown) => {
    runs.start(readGitRequest(message), (reply) => {
      port.postMessage(reply, [reply.stdout.buffer as ArrayBuffer, reply.stderr.buffer as ArrayBuffer]);
      Atomics.store(cell, 0, 1);
      Atomics.notify(cell, 0);
    });
  });
  port.unref();
  return runs;
}
