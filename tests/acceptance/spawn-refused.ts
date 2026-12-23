const PRELOAD = new URL('../harness/spawn-refused.mjs', import.meta.url).href;

// git fails to start with this code, every time or the given number of times.
export function refusedStarts(code: string, times?: number): NodeJS.ProcessEnv {
  return { NODE_OPTIONS: `--import=${PRELOAD}`, LAWCHECK_TEST_REFUSAL: code, ...(times === undefined ? {} : { LAWCHECK_TEST_REFUSALS: String(times) }) };
}
