export const LAW = '.lawcheck/law.yaml';
export const RULES_DIR = '.lawcheck/rules/';
export const RULES_LIB = `${RULES_DIR}lib/`;
export const CONFIG = '.lawcheck/config.yaml';
export const LOCAL_CONFIG = '.lawcheck/config.local.yaml';
export const VERDICTS = '.lawcheck/verdicts';
export const ATTRIBUTES = '.lawcheck/.gitattributes';
export const LOCAL = '.lawcheck/.local';

export const WRITTEN = new Set([VERDICTS, ATTRIBUTES]);

export function touchesLaw(path: string): boolean {
  return path === LAW || path === CONFIG || path.startsWith(RULES_DIR);
}
