import { execFileSync } from 'node:child_process';

const DATE = /^date (\d{4}-\d{2}-\d{2})$/;

// Each file of a folder with the day of each commit that touched it, the newest first. A shallow clone holds one commit, which would date every file alike, so it gives no date, and neither does a folder outside git.
function daysIn(root, folder) {
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  let log;
  try {
    if (git('rev-parse', '--is-shallow-repository').trim() === 'true') return [];
    log = git('log', '--format=date %cs', '--name-only', '--no-renames', '--', folder);
  } catch {
    // No git, or no repository: a build from a downloaded copy of the files still works, without dates.
    return [];
  }
  const days = [];
  let date = '';
  for (const line of log.split('\n')) {
    const found = DATE.exec(line);
    if (found) date = found[1];
    else if (line !== '') days.push([line, date]);
  }
  return days;
}

// The day each file of a folder last changed, by its path from the root.
export const changedOn = (root, folder) => new Map(daysIn(root, folder).reverse());

// The day each file of a folder came into the repository, which is public, so it is the day the page was first published.
export const addedOn = (root, folder) => new Map(daysIn(root, folder));

const URL_LINE = /<url><loc>([^<]*)<\/loc>(?:<lastmod>([^<]*)<\/lastmod>)?/g;

export function sitemapProblems(sitemap, pages, dates) {
  if (sitemap === null) return ['sitemap.xml is missing'];
  const listed = new Map([...sitemap.matchAll(URL_LINE)].map((match) => [match[1], match[2]]));
  const out = [];
  for (const { url, source } of pages) {
    const [shown, changed] = [listed.get(url), dates.get(source)];
    const git = changed === undefined ? 'has no date in git' : `changed on ${changed}`;
    if (!listed.has(url)) out.push(`sitemap.xml does not hold ${url}`);
    else if (shown !== changed) out.push(`sitemap.xml dates ${url} ${shown ?? 'not at all'}, and ${source} ${git}`);
  }
  return out;
}
