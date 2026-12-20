import { readFileSync } from 'node:fs';
import { DOCS_DIR } from './adapters/own-files/package.js';
import { errorResult, usageError } from './args.js';
import type { CheckContext, Result } from './args.js';
import { nearestKey } from './core/text/near.js';
import { pageJson, pageText, topicList, topicsJson } from './output/docs.js';
import type { Topic } from './output/docs.js';
import type { Arguments } from './steps/opening/args.js';

class Missing extends Error {}

function packaged(file: string): string {
  try {
    return readFileSync(`${DOCS_DIR}${file}`, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    throw new Missing(`${file} is missing from this installation of Lawcheck`);
  }
}

export function topics(): Topic[] {
  return JSON.parse(packaged('topics.json')) as Topic[];
}

export function page(id: string): string {
  return packaged(`${id}.md`);
}

export async function docs(args: Arguments, context: CheckContext, json: boolean): Promise<Result> {
  try {
    return await show(args, context, json);
  } catch (error) {
    if (!(error instanceof Missing)) throw error;
    return errorResult([{ code: 'internal', file: null, line: null, message: error.message, next: 'reinstall Lawcheck, then run lawcheck check' }], json, 'docs');
  }
}

async function show(args: Arguments, _context: CheckContext, json: boolean): Promise<Result> {
  if (args.words.length > 1) return usageError('docs takes one topic at most', json, 'docs');
  const list = topics();
  const id = args.words[0];
  if (id === undefined) {
    return { code: 0, stdout: json ? topicsJson(list) : topicList(list) };
  }
  const topic = list.find((t) => t.id === id);
  if (topic === undefined) {
    const near = nearestKey(id, list.map((t) => t.id));
    return usageError(`there is no topic '${id}'${near === null ? '' : ` (did you mean '${near}'?)`}; lawcheck docs lists them`, json, 'docs');
  }
  const text = page(id);
  return { code: 0, stdout: json ? pageJson(topic, text) : pageText(topic, text, list) };
}
