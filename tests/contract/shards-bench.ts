import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Event, type Shard } from '../harness/merge.ts';
import { testFolder } from '../harness/tool.ts';
import { ROOT } from '../harness/sets.ts';

export const ok = (file: string, name: string): Event => ({ type: 'test:pass', data: { file: join(ROOT, file), name, nesting: 0, details: { duration_ms: 5 } } });

export const shard = (index: number, of: number, files: string[], status = 0): Shard => ({
  meta: { system: 'linux', node: 'v24', shard: index, of, files, started: 0, ended: 1000, status },
  events: files.map((f) => ok(f, `${f} test`)),
});

export function recorded(shards: { meta: Record<string, unknown>; events: Event[] }[]): string {
  const dir = testFolder('lawcheck-merge-').dir;
  for (const { meta, events } of shards) {
    writeFileSync(join(dir, `meta-${meta.shard}.json`), JSON.stringify(meta));
    writeFileSync(join(dir, `events-${meta.shard}.jsonl`), events.map((e) => JSON.stringify(e)).join('\n'));
  }
  return dir;
}
