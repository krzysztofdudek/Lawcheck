import { writeSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FILE_STAYS_MS } from '../numbers.ts';

// For the harness's own test alone, which cannot wait the whole time; it lowers the wait and never raises it.
export const LOWER_STAYS_VARIABLE = 'LAWCHECK_FILE_STAYS_MS';

const ROOT_DIR = fileURLToPath(new URL('../..', import.meta.url));

// --test-timeout cuts single tests only, and --test-force-exit would pass such a file as green.
export function endAFileThatStays(path: string): void {
  if (!/\.test\.[cm]?[jt]s$/.test(path)) return;
  const lowered = Number(process.env[LOWER_STAYS_VARIABLE]);
  const wait = Number.isInteger(lowered) && lowered > 0 ? Math.min(lowered, FILE_STAYS_MS) : FILE_STAYS_MS;
  after(() => {
    setTimeout(() => {
      const holds = process.getActiveResourcesInfo().join(', ');
      writeSync(2, `stays ${relative(ROOT_DIR, path).split(sep).join('/')}: its process had not ended ${wait} ms after its last test, held by ${holds}\n`);
      process.exit(1);
    }, wait).unref();
  });
}
