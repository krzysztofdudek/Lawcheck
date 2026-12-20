import { usage } from '../../core/report/errors.js';
import { nearestKey } from '../../core/text/near.js';
import { pageJson, pageText, topicList, topicsJson } from '../../output/docs.js';
import type { Topic } from '../../output/docs.js';
import type { Arguments } from '../../steps/opening/args.js';
import { ownPage } from '../../steps/opening/own-page.js';
import type { Answer, CommandContext } from '../../steps/running/command.js';
import { stopped } from '../../steps/running/stopped.js';

export function topics(): Topic[] {
  return JSON.parse(ownPage('topics.json')) as Topic[];
}

export function page(id: string): string {
  return ownPage(`${id}.md`);
}

function topicOf(list: Topic[], id: string): Topic {
  const topic = list.find((known) => known.id === id);
  if (topic !== undefined) return topic;
  const near = nearestKey(id, list.map((known) => known.id));
  throw usage(`there is no topic '${id}'${near === null ? '' : ` (did you mean '${near}'?)`}; lawcheck docs lists them`);
}

export async function docs({ words }: Arguments, { json }: CommandContext): Promise<Answer> {
  return stopped(() => {
    if (words.length > 1) throw usage('docs takes one topic at most');
    const list = topics();
    const [id] = words;
    if (id === undefined) return { code: 0, stdout: json ? topicsJson(list) : topicList(list) };
    const topic = topicOf(list, id);
    const text = page(id);
    return { code: 0, stdout: json ? pageJson(topic, text) : pageText(topic, text, list) };
  });
}
