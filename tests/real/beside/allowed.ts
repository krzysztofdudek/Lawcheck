import type { Allowed } from './judge.ts';

// What the changelog says of the versions after the old one. The old version already does what stands from its own heading down.
function linesAfter(old: string, changelog: string): string[] {
  const lines = changelog.split(/\r?\n/);
  return lines.slice(0, Math.max(0, lines.findIndex((line) => line.startsWith(`## [${old}]`))));
}

// The list of differences the changelog tells the user of. An entry whose line the changelog does not hold above the old version allows nothing, so the run stops on it.
export function allowedFrom(list: string, changelog: string, old: string): Allowed[] {
  const entries = JSON.parse(list) as Allowed[];
  const lines = new Set(linesAfter(old, changelog));
  for (const { repository, change, finding, changelog: line } of entries) {
    if (![repository, finding, line].every((value) => typeof value === 'string' && value !== '') || !['new', 'gone', 'debt'].includes(change)) throw new Error('allowed-differences.json: an entry names repository, change (new, gone or debt), finding and changelog');
    if (!lines.has(line)) throw new Error(`allowed-differences.json: CHANGELOG.md holds no line ${JSON.stringify(line)} above the heading of ${old}`);
  }
  return entries;
}
