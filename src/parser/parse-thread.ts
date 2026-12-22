import { parentPort, workerData } from 'node:worker_threads';
import type { FlatTree } from '../protocol/flat-tree.js';
import { readParseJob, readParseStart, threadPort } from '../protocol/parse-thread.js';
import type { ParseAnswer } from '../protocol/parse-thread.js';
import { flatten, parserHost } from './tree.js';

// The library asks for the runtime's identity only to name a grammar in a cache, and a thread keeps none.
const port = threadPort(parentPort);
const host = parserHost(readParseStart(workerData).grammarDir, () => '');

port.on('message', (message: unknown) => {
  const { id, path, content, language } = readParseJob(message);
  const answer = (tree: FlatTree | null) => {
    port.postMessage({ id, tree } satisfies ParseAnswer, tree === null ? [] : [tree.nodes.buffer]);
  };
  host.withParsedFile(path, content, flatten, language).then(answer, () => answer(null));
});
