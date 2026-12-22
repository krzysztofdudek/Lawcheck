import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// The marketplace of the repository names the plugin of the last release, so a marketplace that offers the plugin of a checkout needs an entry of its own.
export function marketOf(checkout: string, folder: string): string {
  const market = join(folder, 'market');
  const manifest = JSON.parse(readFileSync(join(checkout, '.claude-plugin', 'marketplace.json'), 'utf8')) as { plugins: { source: unknown }[] };
  for (const entry of manifest.plugins) entry.source = './plugin';
  mkdirSync(join(market, '.claude-plugin'), { recursive: true });
  writeFileSync(join(market, '.claude-plugin', 'marketplace.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  cpSync(join(checkout, 'plugin'), join(market, 'plugin'), { recursive: true });
  return market;
}
