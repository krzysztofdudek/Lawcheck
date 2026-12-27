// Run: npm --prefix site run build. The pages of a VitePress site carry their base in every link and asset, so one build cannot answer at two paths.
// The first build answers at the root of the documentation's host, the second under DOCS_PATH in the same folder.
import { spawnSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOCS_PATH } from './theme/address.mjs';

const site = import.meta.dirname;
const vitepress = fileURLToPath(new URL('./node_modules/vitepress/bin/vitepress.js', import.meta.url));
for (const base of ['/', `${DOCS_PATH}/`]) {
  const env = { ...process.env, LAWCHECK_DOCS_BASE: base };
  const { status } = spawnSync(process.execPath, [vitepress, 'build'], { cwd: site, env, stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}
// The host has one 404.html for every path, so it is the one whose links and assets lie under DOCS_PATH.
const dist = join(site, '.vitepress', 'dist');
copyFileSync(join(dist, DOCS_PATH, '404.html'), join(dist, '404.html'));
