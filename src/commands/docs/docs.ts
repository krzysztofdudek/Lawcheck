import { usage } from '../../core/report/errors.js';
import { nearestKey } from '../../core/text/near.js';
import { pageJson, pageText, topicList, topicsJson } from '../../output/docs.js';
import type { OwnFilesDoor } from '../../core/doors/own-files.js';
import type { Topic } from '../../output/docs.js';
import type { Arguments } from '../../steps/opening/args.js';
import { ownPage } from '../../steps/opening/own-page.js';
import type { Answer, CommandContext } from '../../steps/running/command.js';
import { stopped } from '../../steps/running/stopped.js';

export function topics(ownFiles: OwnFilesDoor): Topic[] {
  return JSON.parse(ownPage(ownFiles, 'topics.json')) as Topic[];
}

export function page(ownFiles: OwnFilesDoor, id: string): string {
  return ownPage(ownFiles, `${id}.md`);
}

function topicOf(list: Topic[], id: string): Topic {
  const topic = list.find((known) => known.id === id);
  if (topic !== undefined) return topic;
  const near = nearestKey(id, list.map((known) => known.id));
  throw usage(`there is no topic '${id}'${near === null ? '' : ` (did you mean '${near}'?)`}; lawcheck docs lists them`);
}

export async function docs({ words }: Arguments, { json, tools }: CommandContext): Promise<Answer> {
  return stopped(() => {
    if (words.length > 1) throw usage('docs takes one topic at most');
    const list = topics(tools.ownFiles);
    const [id] = words;
    if (id === undefined) return { code: 0, stdout: json ? topicsJson(list) : topicList(list) };
    const topic = topicOf(list, id);
    const text = page(tools.ownFiles, id);
    return { code: 0, stdout: json ? pageJson(topic, text) : pageText(topic, text, list) };
  });
}
