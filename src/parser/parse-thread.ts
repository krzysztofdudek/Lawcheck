import { serialize } from 'node:v8';
import { parentPort, workerData } from 'node:worker_threads';
import { extractCsharpRefs, extractorForLanguage } from '@chrisdudek/runes/relations';
import { readParseJob, readParseStart, threadPort } from '../protocol/parse-thread.js';
import type { ParseAnswer, ParseJob } from '../protocol/parse-thread.js';
import { partsIn } from './found-in.js';
import type { Parts } from './found-in.js';
import { parserHost } from './tree.js';

// The library asks for the runtime's identity only to name a grammar in a cache, and a thread keeps none.
const port = threadPort(parentPort);
const host = parserHost(readParseStart(workerData).grammarDir, () => '');
const by = { extractorForLanguage, extractCsharpRefs };

function answer({ id }: ParseJob, { tree, names, uses, failed, parserFull, parserBroke }: Parts): void {
  const transfer: ArrayBuffer[] = [];
  const message: ParseAnswer = { id, tree };
  if (tree !== null) transfer.push(tree.nodes.buffer);
  if (names !== undefined) message.names = names;
  if (uses !== undefined) {
    // A copy, since the bytes stand in a buffer with room to grow.
    message.uses = new Uint8Array(serialize(uses));
    transfer.push(message.uses.buffer);
  }
  if (failed !== undefined) message.failed = failed;
  if (parserFull === true) message.parserFull = true;
  if (parserBroke === true) message.parserBroke = true;
  port.postMessage(message, transfer);
}

port.on('message', (message: unknown) => {
  const job = readParseJob(message);
  void partsIn(host, by, job).then((parts) => answer(job, parts));
});
