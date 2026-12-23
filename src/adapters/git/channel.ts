import { receiveMessageOnPort } from 'node:worker_threads';
import type { MessagePort } from 'node:worker_threads';
import { readGitReply, readGitRequest } from '../../protocol/git-requests.js';
import type { GitReply, GitRequest } from '../../protocol/git-requests.js';
import { Runs } from '../processes/run-program.js';

export function askMainThread(port: MessagePort, flag: Int32Array, request: GitRequest): GitReply {
  Atomics.store(flag, 0, 0);
  port.postMessage(request);
  // The notify of the answer before this one can come only now and wake the thread with nothing to read. So the flag alone says that the answer is there, and nothing but the next request takes it down: taken down after an early wake, it could take the word of this answer with it, and the thread would wait for ever.
  while (Atomics.load(flag, 0) === 0) Atomics.wait(flag, 0, 0);
  return readGitReply(receiveMessageOnPort(port)!.message);
}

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
