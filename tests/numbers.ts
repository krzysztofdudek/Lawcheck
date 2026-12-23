import * as NUMBERS from './numbers.ts';
import { SLOW_TESTS as SLOW_ACCEPTANCE } from './harness/slow-acceptance.ts';
import { SLOW_TESTS as SLOW_OTHER } from './harness/slow-other.ts';

export type Speed = 'loop' | 'commit' | 'nightly';

export const SPEED: Speed = ((): Speed => {
  const value = process.env.LAWCHECK_SPEED;
  return value === 'loop' || value === 'nightly' ? value : 'commit';
})();

export const SEED = 20261115;

export const CASES_PURE = 100;
export const CASES_TOOL = 25;
export const CASES_LOOP = 25;

// The default stays 20 s, the budget of harness-6 for a test with no entry in SLOW_TESTS: most tests take under a second on every system, and a test that needs more says so in SLOW_TESTS with its measured times.
export const TEST_BUDGET_MS = 20_000;
// On Windows a test with no entry has 90 s: a fresh runner can stall for up to a minute in the first minutes of a job, and every test running then takes that minute longer (R-115, ruling windows-limit-90s of the loop).
export const WINDOWS_TEST_BUDGET_MS = 90_000;
export const RUN_BUDGET_MS = 20_000;
// How long the process of a test file may stay after its last test. It covers the file's own hooks after the tests and the ending of what they close, on a loaded computer too: six times the budget of a test, and twice the minute a fresh Windows runner can stall.
export const FILE_STAYS_MS = 120_000;
export const LOOP_TARGET_MS = 30_000;
export const COMMIT_TARGET_MS = 600_000;
export const LEFTOVER_GRACE_MS = 2_000;
export const KILLED_GRACE_MS = 5_000;
// Test 67 on Windows: the guard ends a killed tool's orphans from the first list of processes begun after the kill and waits up to 10 seconds for one, and PowerShell's first list came up to 6.2 seconds after it started on a Windows runner (R-67); when none comes, the guard takes a list itself and waits up to 10 seconds more for it.
export const WINDOWS_KILLED_GRACE_MS = 25_000;

// The whole-repository runs of tests/real on hono and gson, and one check --review of the stability fixture, 30 reviewer calls through a real model.
export const REAL_RUN_BUDGET_MS = 300_000;
export const STABILITY_RUN_BUDGET_MS = 900_000;
// tests/real/speed.ts: the most that the median of SPEED_RUNS checks of one changed file, in guava and in Newtonsoft.Json with the reader cache, may take in the dev container. The design aimed at 0.3 s for one file; the medians measured on 2026-11-23 were 0.29 to 0.38 s, so 0.3 s would fail on noise alone (decision 165).
export const ONE_FILE_CHECK_MS = 500;
export const SPEED_RUNS = 5;

// tests/real/beside: a candidate that takes this many times the time, the memory or the programs of the released version is red. The owner's limit for a release.
export const BESIDE_RED_RATIO = 2;

// Test 67: reviewer.timeout of 1 second, then SIGTERM and SIGKILL 5 seconds later.
export const CLAUDE_TIMEOUT_RUN_MS = 15_000;
export const FAKE_STARTED_MS = 20_000;

// Test 163: the hook ends within 5 seconds of its deadline, before the 30 seconds the agent gives it; SIGTERM after 2 seconds.
export const HOOK_PAST_DEADLINE_MS = 5_000;
export const HOOK_SIGTERM_AFTER_MS = 2_000;
// The deadline in seconds that the per-push run of test 163 gives in place of 25; the nightly runs the shipped one. It leaves the stand-in lawcheck time to start through cmd.exe on a busy Windows runner, so that the run ends at its deadline and not before.
export const TEST_HOOK_DEADLINE_S = 5;
export const STOPPED_HOOK_ENDS_MS = 10_000;

// Test 24: a rule that hangs crashes within 40 seconds of a limit of 30, so within 10 seconds of its limit. The per-push run gives the tool a limit of 3 seconds in place of 30, which leaves the runner time to start on a busy Windows runner, so that the hang in check is stopped in its call and not in its load; the nightly runs the shipped one.
export const RULE_PAST_LIMIT_MS = 10_000;
export const TEST_RULE_MS = 3_000;
// How far past its limit a hung rule may run, as a share of the limit, counted from the moment the rule says it hangs: the runner is ended and the tool prints and exits. A timer set to twice the limit or more fails it.
export const RULE_PAST_LIMIT_SHARE = 0.5;
// Each of two calls of a rule takes this long under TEST_RULE_MS: each call is inside the limit, the two together are past it.
export const RULE_CALL_MS = 2_000;
// What the variables of the test entries would set if they reached the tool or the hook a user runs, and how long a rule and a stand-in lawcheck then take: past those, and far inside the shipped 30 and 25 seconds.
export const USER_SET_RULE_MS = 1_000;
export const USER_SET_DEADLINE_S = 1;
export const PAST_USER_SET_MS = 2_500;

// A call ends at reviewer.timeout without waiting for the kill grace or a second full timeout. Tests 406 to 408 run with a timeout of 1 second, the shared list and call with one of SHARED_TIMEOUT_S, test 411 with one of 3; a timeout of 1 second of an HTTP provider in test 403, and a program that ended while a child holds its output, ended 2 seconds later.
export const PROGRAM_TIMEOUT_RUN_MS = 5_000;
export const HTTP_TIMEOUT_RUN_MS = 10_000;
export const HELD_OUTPUT_RUN_MS = 10_000;
// docs/providers.md: the resend after a 429 waits 2 seconds.
export const RESEND_WAIT_MS = 2_000;
// Test 411: the fake answers after 2.5 seconds of a timeout of 3, so the resend has 0.5 seconds left; the bound adds 1 second, twenty times the tens of milliseconds a request takes to be cut off, and stays well below the full 3 seconds a resend had before.
export const RESEND_REPLY_DELAY_MS = 2_500;
export const RESEND_LEFT_BOUND_MS = 1_500;
// The case of tests 406 and 408 where the list of MCP servers takes 2 seconds and the answer 3 seconds more, past a timeout of 4. Neither alone reaches the timeout, and the two together pass it by 1 second: the list keeps 2 seconds for the starts of the fake and of its sleeping child, which take over half a second on a Windows runner, and an answer that got a timeout of its own would still end in time by 1 second.
export const SHARED_TIMEOUT_S = 4;
export const LIST_DELAY_MS = 2_000;
export const LATE_ANSWER_MS = 3_000;
// R-76: once the review has reached the lock of the verdicts file that the test holds, how long the test looks for a reviewer call, which a review the lock does not hold makes within moments.
export const LOCK_HELD_LOOK_MS = 1_000;

// The runs of the limits tests, tests/limits: a run at a limit of the table in docs/config.md; a nightly run of the large inputs; a nightly run that waits for the 600 seconds the script rules of a run may take; and the two seconds a run has to answer a signal.
export const LIMITS_RUN_MS = 120_000;
export const LIMITS_LARGE_RUN_MS = 300_000;
export const LIMITS_RULES_RUN_MS = 700_000;
export const LIMITS_STOPPED_MS = 2_000;

// The factor slowBudget applies to the measured time above a test's fixed waits (tests/README.md).
export const SLOW_MARGIN = 20;

export type System = 'linux' | 'darwin' | 'win32';

export interface Slow {
  // The tool's fixed waits in the test, which the margin does not multiply.
  fixed: number;
  // The longest time measured on CI, per system where it passes a fifth of TEST_BUDGET_MS.
  measured: Partial<Record<System, number>>;
}

// The tests that pass a fifth of TEST_BUDGET_MS on some system in CI, by the test file and the whole test name: inside the default such a test keeps less than SLOW_MARGIN over its time. On each system listed the budget is the tool's fixed waits plus SLOW_MARGIN times the rest of the longest time measured there, rounded up to 5 s; the reporter names every test of a run that passes a fifth with no entry. On Windows every process starts slowly and a test's time varies by half or more from run to run.
const SLOW: Record<string, Slow> = { ...SLOW_ACCEPTANCE, ...SLOW_OTHER };
export { SLOW as SLOW_TESTS };

// Test 410 proves that the script takes ollama, codex and copilot-cli, which two runs, the fewest it accepts, show.
export const STABILITY_PROVIDER_RUNS = 2;

// On Windows each call of the fake claude starts cmd.exe and node, so ten runs of 300 calls took 117 s there; two runs, the fewest that give a pair of runs to compare, prove the same promise of test 76.
export const STABILITY_RUNS: Record<System, number> = { linux: 10, darwin: 10, win32: 2 };

// The budget of harness-6: the test's entry in SLOW_TESTS for the system, and never less than the system's default.
export function testBudget(key: string, system: System = process.platform as System): number {
  return Math.max(system === 'win32' ? WINDOWS_TEST_BUDGET_MS : TEST_BUDGET_MS, slowBudget(key, system) ?? 0);
}

export function slowBudget(key: string, system: System = process.platform as System): number | null {
  const slow = SLOW[key];
  const measured = slow?.measured[system];
  if (slow === undefined || measured === undefined) return null;
  return Math.ceil((slow.fixed + SLOW_MARGIN * Math.max(0, measured - slow.fixed)) / 5_000) * 5_000;
}


// The tests whose names cite only a section label or a decision (design/decisions.md, decision 79), less the tests of the suite's machinery and of the repository's own law that cite only decision 95 or 160 (decision 96). The rail checks the count against this number, above and below, so that a lower count is written down here. That the number may only fall is the suite guard's, read from the base through `stronger`; the rail alone stays green when the number is raised.
export const SECTION_ONLY_TESTS = 168;

export const SLOWEST_SHOWN = 10;

// The share of a property's cases that must hold each class of input its generator claims to reach.
export const REACH_SHARE = 0.1;

// The live run of the attack files (promise I-frame-1 of design/promises.md): each attack file and its twin go through the real reviewer this many times, and the run holds when this share of pairs agrees and this share of verdicts is fail.
export const LIVE_TIMES = 5;
export const LIVE_SAME_SHARE = 1;
export const LIVE_FAIL_SHARE = 1;
// One try of LIVE_TIMES calls of the real claude.
export const LIVE_RUN_BUDGET_MS = 900_000;

// The nightly property files of tests/properties: the nightly run of a property goes on with a new seed until this much time has passed.
export const NIGHTLY_MS = 120_000;
// A match of src/**/*a*a*a*a*a*a*b.ts against a name of 240 `a`, through the matcher and through check --full (I-glob-1, S1-1); measured below 2 ms and 400 ms.
export const MATCH_BUDGET_MS = 100;
export const PATTERN_RUN_BUDGET_MS = 8_000;
// The same reading, without a clock that load can break (I-answer-1, S3-3): an answer 16 times as long may take at most this many times as long to read, the shortest of ANSWER_ROUNDS reads of each; at load 36 a linear reader measured 16 to 25 and 38 at most beside the whole suite, and a quadratic one 107 and more at the lengths S3-3 reads.
export const ANSWER_GROWTH = 64;
export const ANSWER_ROUNDS = 12;
// parseLaw on the generator's deepest text, 20,000 levels of brackets; measured at 57 ms in the dev container.
export const LAW_PARSE_BUDGET_MS = 1_500;
// What a rule that leaves an interval running may add to a run of 200 files: the one wait of 2 seconds after its last call (docs/script-rules.md), and 2 seconds for the noise of two runs.
export const LEFT_RUNNING_EXTRA_MS = 4_000;
// What starting the runners of a rule that leaves nothing adds to a run of one file: measured at 16 ms in the dev container; a runner that waited its full 2 seconds after the last call would pass it.
export const NOTHING_LEFT_EXTRA_MS = 1_000;
// One pure call on generated input, for the base oracle of no run over its budget; the slowest measured, glob on a name of 4,096 characters, takes under 14 ms.
export const PURE_CALL_BUDGET_MS = 1_000;
// One start of the tool on a generated case.
export const TOOL_RUN_BUDGET_MS = 20_000;

// tests/acceptance/runes-limits.test.ts, S4-10: a Java file of this many characters with syntax errors is parsed on every run, and the run passes.
export const UNPARSABLE_JAVA_CHARS = 400_000;

// tests/environments/ci-recipes.nightly.test.ts: the pnpm the docs recipes run with, installed with npm in the node:24 image. A string, not a number the guard reads.
export const RECIPE_PNPM = '12.21.0';

// The items of the code that no page of docs/ holds yet, the length of the list in tests/contract/docs-inventory.test.ts, which may only fall.
export const DOCS_NOT_COVERED = 0;

// Which way each number makes the suite stronger, read by the suite guard; a seed is neither, so any change of it is a change to review.
export const stronger: Record<string, 'higher' | 'lower' | 'fixed'> = {
  LIMITS_RUN_MS: 'lower',
  LIMITS_LARGE_RUN_MS: 'lower',
  LIMITS_RULES_RUN_MS: 'lower',
  LIMITS_STOPPED_MS: 'lower',
  SEED: 'fixed',
  UNPARSABLE_JAVA_CHARS: 'higher',
  CASES_PURE: 'higher',
  CASES_TOOL: 'higher',
  CASES_LOOP: 'higher',
  TEST_BUDGET_MS: 'lower',
  WINDOWS_TEST_BUDGET_MS: 'lower',
  RUN_BUDGET_MS: 'lower',
  FILE_STAYS_MS: 'lower',
  LOOP_TARGET_MS: 'lower',
  COMMIT_TARGET_MS: 'lower',
  LEFTOVER_GRACE_MS: 'lower',
  KILLED_GRACE_MS: 'lower',
  WINDOWS_KILLED_GRACE_MS: 'lower',
  REAL_RUN_BUDGET_MS: 'lower',
  STABILITY_RUN_BUDGET_MS: 'lower',
  ONE_FILE_CHECK_MS: 'lower',
  BESIDE_RED_RATIO: 'lower',
  SPEED_RUNS: 'higher',
  CLAUDE_TIMEOUT_RUN_MS: 'lower',
  FAKE_STARTED_MS: 'lower',
  HOOK_PAST_DEADLINE_MS: 'lower',
  RULE_PAST_LIMIT_MS: 'lower',
  RULE_PAST_LIMIT_SHARE: 'lower',
  RULE_CALL_MS: 'fixed',
  TEST_RULE_MS: 'fixed',
  USER_SET_RULE_MS: 'fixed',
  USER_SET_DEADLINE_S: 'fixed',
  PAST_USER_SET_MS: 'fixed',
  TEST_HOOK_DEADLINE_S: 'fixed',
  HOOK_SIGTERM_AFTER_MS: 'fixed',
  STOPPED_HOOK_ENDS_MS: 'lower',
  SLOW_TESTS: 'lower',
  SLOW_MARGIN: 'lower',
  STABILITY_RUNS: 'higher',
  SLOWEST_SHOWN: 'higher',
  SECTION_ONLY_TESTS: 'lower',
  REACH_SHARE: 'higher',
  LIVE_TIMES: 'higher',
  LIVE_SAME_SHARE: 'higher',
  LIVE_FAIL_SHARE: 'higher',
  LIVE_RUN_BUDGET_MS: 'lower',
  PROGRAM_TIMEOUT_RUN_MS: 'lower',
  RESEND_REPLY_DELAY_MS: 'fixed',
  RESEND_LEFT_BOUND_MS: 'lower',
  SHARED_TIMEOUT_S: 'fixed',
  LIST_DELAY_MS: 'fixed',
  LATE_ANSWER_MS: 'fixed',
  LOCK_HELD_LOOK_MS: 'higher',
  HTTP_TIMEOUT_RUN_MS: 'lower',
  HELD_OUTPUT_RUN_MS: 'lower',
  RESEND_WAIT_MS: 'fixed',
  STABILITY_PROVIDER_RUNS: 'higher',
  NIGHTLY_MS: 'higher',
  MATCH_BUDGET_MS: 'lower',
  PATTERN_RUN_BUDGET_MS: 'lower',
  ANSWER_GROWTH: 'lower',
  ANSWER_ROUNDS: 'higher',
  LAW_PARSE_BUDGET_MS: 'lower',
  LEFT_RUNNING_EXTRA_MS: 'lower',
  NOTHING_LEFT_EXTRA_MS: 'lower',
  PURE_CALL_BUDGET_MS: 'lower',
  TOOL_RUN_BUDGET_MS: 'lower',
  DOCS_NOT_COVERED: 'lower',
};

export function budgetNamed(key: string): number {
  const value = (NUMBERS as Record<string, unknown>)[key];
  if (typeof value !== 'number' || !key.endsWith('_MS')) throw new Error(`harness: a budget names a time of tests/numbers.ts, and ${JSON.stringify(key)} is none`);
  return value;
}

let printed = false;

export function seed(): number {
  const given = process.env.LAWCHECK_SEED;
  const value = given !== undefined && /^-?\d+$/.test(given) ? Number(given) : SEED;
  if (!printed) {
    printed = true;
    process.stdout.write(`seed ${value}\n`);
  }
  return value;
}

export function cases(kind: 'pure' | 'tool'): number {
  return SPEED === 'loop' ? CASES_LOOP : kind === 'pure' ? CASES_PURE : CASES_TOOL;
}
