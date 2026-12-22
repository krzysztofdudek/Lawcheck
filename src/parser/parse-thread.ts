import { parentPort, workerData } from 'node:worker_threads';
import { extractCsharpRefs, extractorForLanguage } from '@chrisdudek/runes/relations';
import type { ParsedFile } from '@chrisdudek/runes/relations';
import type { FlatTree } from '../protocol/flat-tree.js';
import { readParseJob, readParseStart, threadPort } from '../protocol/parse-thread.js';
import type { ParseAnswer, ParseJob, Wanted } from '../protocol/parse-thread.js';
import { foundIn } from './found-in.js';
import type { FoundInFile } from './found-in.js';
import { flatten, parserHost } from './tree.js';

// The library asks for the runtime's identity only to name a grammar in a cache, and a thread keeps none.
const port = threadPort(parentPort);
const host = parserHost(readParseStart(workerData).grammarDir, () => '');

function giveTree({ id, path, content, language }: ParseJob): void {
  const answer = (tree: FlatTree | null) => {
    port.postMessage({ id, tree } satisfies ParseAnswer, tree === null ? [] : [tree.nodes.buffer]);
  };
  host.withParsedFile(path, content, flatten, language).then(answer, () => answer(null));
}

function giveFound({ id, path, content, language: beside }: ParseJob, { file, language, ...asked }: Wanted): void {
  const answer = (rest: Partial<ParseAnswer<FoundInFile>>) => port.postMessage({ id, tree: null, ...rest } satisfies ParseAnswer);
  const by = { extractorForLanguage, extractCsharpRefs };
  const find = (tree: ParsedFile['tree']) => foundIn(by, { path: file, content, tree, language, newParser: host.newParser }, asked);
  const failed = (error: unknown) => answer({ failed: String(error instanceof Error ? error.message : error) });
  host.withParsedFile(path, content, find, beside).then((found) => answer({ found }), failed);
}

port.on('message', (message: unknown) => {
  const job = readParseJob(message);
  if (job.wanted === undefined) giveTree(job);
  else giveFound(job, job.wanted);
});
