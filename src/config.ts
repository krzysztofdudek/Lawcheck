import { statSync } from 'node:fs';
import { join } from 'node:path';
import { readFailure } from './core/report/errors.js';
import { CONFIG_BYTES } from './core/report/limits.js';
import { CONFIG, LOCAL_CONFIG } from './core/report/paths.js';
import { inFile, parseConfig, settle } from './core/settings/layers.js';
import type { ConfigText, Variables } from './core/settings/layers.js';
import { DEFAULT_CONFIG } from './core/settings/settings.js';
import type { ConfigProblem, ReviewerConfig, SettingProblem, Settings } from './core/settings/settings.js';
import { decode } from './core/text/lines.js';
import { readWhole } from './limits.js';

export class ConfigTooLarge extends Error {
  constructor(
    readonly bytes: number,
    readonly file: string = CONFIG,
  ) {
    super(`${file} holds ${bytes} bytes`);
  }
}

function readText(root: string, file: string): { text: string | null } | { problems: SettingProblem[] } {
  const path = join(root, file);
  try {
    if (!statSync(path).isFile()) return { problems: [{ file, line: 1, message: `${file} is no file` }] };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return { text: null };
    return { problems: [{ file, line: 1, message: `${file} cannot be read (${code ?? 'an error'})` }] };
  }
  let bytes: Uint8Array;
  try {
    bytes = readWhole(path, file);
  } catch (error) {
    return { problems: [{ file, line: 1, message: `${file} cannot be read (${readFailure(error)})` }] };
  }
  if (bytes.length > CONFIG_BYTES) throw new ConfigTooLarge(bytes.length, file);
  return { text: decode(bytes) };
}

export function readConfig(root: string): { config: ReviewerConfig } | { problems: ConfigProblem[] } {
  const read = readText(root, CONFIG);
  if ('problems' in read) return { problems: inFile(read.problems) };
  return read.text === null ? { config: { ...DEFAULT_CONFIG } } : parseConfig(read.text);
}

// The settings in force on this machine: the variables over config.local.yaml over config.yaml, key by key. committed stands in for the config.yaml on disk, as the text of another commit does.
export function readSettings(root: string, env: Variables, committed?: string | null): Settings {
  const texts: ConfigText[] = [];
  for (const file of [CONFIG, LOCAL_CONFIG]) {
    if (file === CONFIG && committed !== undefined) {
      texts.push({ file, text: committed });
      continue;
    }
    const read = readText(root, file);
    if ('problems' in read) return read;
    texts.push({ file, text: read.text });
  }
  return settle(texts, env);
}
