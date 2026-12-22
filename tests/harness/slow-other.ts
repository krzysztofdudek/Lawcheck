import type { Slow } from '../numbers.ts';

export const SLOW_TESTS: Record<string, Slow> = {
  // Measured on CI runs 43762617467 and 43764121085: 25 runs of the tool or of a hook.
  "tests/properties/arguments.test.ts > I-args-1: tokens of the tool and junk give usage or a run, never internal, and change nothing in git": { fixed: 0, measured: { darwin: 7_875, linux: 5_085, win32: 9_010 } },
  // Measured on CI runs 43762617467 and 43764121085: 25 runs of the tool or of a hook.
  "tests/properties/arguments.test.ts > I-hook-1: S6-6, S6-8, any input to a hook gives exit 0 with nothing or one hook document, or the defined notice, never a stack trace": { fixed: 0, measured: { darwin: 9_955, linux: 5_762, win32: 13_367 } },
  // Measured on CI runs 43762617467 and 43764121085: 25 sample repositories, a check in text and in JSON each.
  "tests/properties/contents.test.ts > I-lines-1: for any text of a judged file, every finding lies inside it, and the text and JSON forms agree": { fixed: 0, measured: { darwin: 24_953, linux: 12_949, win32: 66_110 } },
  // Measured on CI runs 43762617467 and 43764121085: 25 sequences of git commands, each followed by seven runs of the tool.
  "tests/properties/git-states.test.ts > I-git-3: in any state a sequence of git commands leaves, a check changes nothing in git, its change gives what --full gives for those files, and it prints the same from below the root and twice": { fixed: 0, measured: { darwin: 82_146, linux: 56_267, win32: 231_038 } },
  // Measured on CI runs 43762617467 and 43764121085: 25 laws, each printed back type by type and rule by rule.
  "tests/properties/law.test.ts > I-law-1: an accepted law is printed back by explain, every type and every rule whole": { fixed: 0, measured: { darwin: 19_307, linux: 20_115, win32: 69_905 } },
  // Measured on CI runs 43762617467 and 43764121085: 25 sample repositories with generated names, three runs of the tool each.
  "tests/properties/names.test.ts > I-files-1: every file a type matches is judged, whatever bytes its name holds, and its JSON path maps back to the file on disk": { fixed: 0, measured: { darwin: 30_513, linux: 32_388, win32: 84_470 } },
  // Measured on CI runs 43762617467 and 43764121085: 25 rules, each judged alone and with a second file.
  "tests/properties/rules.test.ts > I-rules-1: S2-4, S2-6, any value a rule returns, throws or rejects with gives findings or a rule-crashed naming its cause, and file A is judged the same alone or with B": { fixed: 0, measured: { darwin: 25_976, linux: 22_921, win32: 75_556 } },
  // The nightly run of a property searches for NIGHTLY_MS, a fixed wait, then ends the case it is in: up to two cases of the commit run's time, at least 5 s.
  "tests/properties/glob.nightly.test.ts > I-glob-1: S1-1, a pattern matches as the reference matcher does, on small input": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 125_000 } },
  "tests/properties/glob.nightly.test.ts > I-glob-1: S1-1, a list with exclusions matches as the reference does": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 125_000 } },
  "tests/properties/glob.nightly.test.ts > I-glob-1: S1-1, any text is a pattern that compiles or one with a named problem": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 125_000 } },
  "tests/properties/glob.nightly.test.ts > I-glob-1: S1-1, a match costs time linear in the name, for any pattern and a name of up to 4,096 bytes": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 125_000 } },
  "tests/properties/answer.nightly.test.ts > I-answer-1: S3-3, the answer read is the one the reading of section 4 takes, on small input": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 125_000 } },
  "tests/properties/answer.nightly.test.ts > I-answer-1: S3-3, any answer is a verdict or a named bad answer, in linear time, with lines in or out of range": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 125_000 } },
  "tests/properties/answer.nightly.test.ts > I-answer-1: S3-4, two verdict objects that agree give their verdict, and a pass followed by a fail is never read as a pass": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 125_000 } },
  "tests/properties/names.nightly.test.ts > I-files-1: a name maps back to its bytes, holds no line break, and the hooks write it the same way": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 125_000 } },
  "tests/properties/names.nightly.test.ts > I-files-1: every file a type matches is judged, whatever bytes its name holds, and its JSON path maps back to the file on disk": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 126_756 } },
  "tests/properties/contents.nightly.test.ts > I-lines-1: lines split as section 3 says, and every waiver sits on a line of the file and covers one": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 125_000 } },
  "tests/properties/contents.nightly.test.ts > I-lines-1: a file is binary exactly when its first 8,000 bytes hold a NUL": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 125_000 } },
  "tests/properties/contents.nightly.test.ts > I-lines-1: for any text of a judged file, every finding lies inside it, and the text and JSON forms agree": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 125_288 } },
  "tests/properties/law.nightly.test.ts > I-law-1: any text as law.yaml is a law or law-invalid at a line of the file": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 125_000 } },
  "tests/properties/law.nightly.test.ts > I-law-1: an accepted law is printed back by explain, every type and every rule whole": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 125_592 } },
  "tests/properties/law.nightly.test.ts > I-law-1: any text as config.yaml is a config or config-invalid at a line of the file": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 125_000 } },
  "tests/properties/rules.nightly.test.ts > I-rules-1: S2-4, S2-6, any value a rule returns, throws or rejects with gives findings or a rule-crashed naming its cause, and file A is judged the same alone or with B": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 126_044 } },
  "tests/properties/git-states.nightly.test.ts > I-git-3: in any state a sequence of git commands leaves, a check changes nothing in git, its change gives what --full gives for those files, and it prints the same from below the root and twice": { fixed: 120_000, measured: { darwin: 126_570, linux: 125_000, win32: 138_482 } },
  "tests/properties/arguments.nightly.test.ts > I-args-1: tokens of the tool and junk give usage or a run, never internal, and change nothing in git": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 125_000 } },
  "tests/properties/arguments.nightly.test.ts > I-hook-1: S6-6, S6-8, any input to a hook gives exit 0 with nothing or one hook document, or the defined notice, never a stack trace": { fixed: 120_000, measured: { darwin: 125_000, linux: 125_000, win32: 125_000 } },
  // The limits tests of the commit set, measured on CI: each starts the tool several times at a limit, which Windows starts slowly.
  'tests/limits/sizes.test.ts > test 254: R-28, a law may hold 10,000 rules, 1,000 types and 1 MiB, and past each it is file-too-large': { fixed: 0, measured: { darwin: 6_233, linux: 4_085, win32: 23_560 } },
  'tests/limits/reviews.test.ts > test 243: S3-6, a second run right after any run prints the same': { fixed: 0, measured: { darwin: 7_475, linux: 4_188, win32: 12_489 } },
  'tests/limits/reviews.test.ts > test 243: S3-6, a plain check right after a passing review passes, with a type whose paths cover .lawcheck/': { fixed: 0, measured: { win32: 4_079 } },
  'tests/limits/sizes.test.ts > test 263: a file whose uses are read may hold 512 KiB, even of the costliest text, past it its uses are not read and the run goes on, and a config may hold 1 MiB': { fixed: 0, measured: { darwin: 8_054, linux: 5_116, win32: 11_260 } },
  'tests/limits/writes.test.ts > test 240: S1-6, S5-13, S8-8, every command writing to an output opened only for reading ends with exit 2': { fixed: 0, measured: { win32: 8_675 } },
  'tests/limits/findings.test.ts > test 235: S2-1, 125,000 and 200,000 findings from one rule give the full report and exit 1': { fixed: 0, measured: { darwin: 5_663, linux: 4_143, win32: 8_518 } },
  'tests/limits/findings.test.ts > test 236: S2-1, 200,001 and 1,000,000 findings from one rule, and 300,000 over three files, are too-many-findings': { fixed: 0, measured: { win32: 7_853 } },
  'tests/limits/findings.test.ts > test 237: the messages of a run may hold 16,777,216 characters together, and a message 4,096': { fixed: 0, measured: { win32: 6_113 } },
  'tests/limits/findings.test.ts > test 264: waivers count toward the findings of a run: 200,000 waivers that name no rule are reported, and one more is too-many-findings': { fixed: 0, measured: { darwin: 4_005, win32: 5_283 } },
  // The nightly limits, measured in the container of 1 GB and 2 CPUs on Linux; the fixed parts are the tool's limits the tests wait on: 30 rules that each pass 30 seconds, 15 at a time; the 600 seconds of the script rules of a run; the 30 seconds of a step.
  'tests/limits/large.nightly.test.ts > test 248: 150,000 files: every one is typed and judged, and the one that breaks a rule is found': { fixed: 0, measured: { linux: 17_662 } },
  'tests/limits/large.nightly.test.ts > test 249: 4 GiB of text across files stops at the file that passes 128 MiB, as text-too-large': { fixed: 0, measured: { linux: 6_119 } },
  'tests/limits/large.nightly.test.ts > test 251: S2-5, 30 rules that hang end as rule-crashed, each after its 30 seconds, within the time of the run': { fixed: 450_000, measured: { linux: 450_462 } },
  'tests/limits/large.nightly.test.ts > test 1640: S2-5, rules that take 29 seconds a file are stopped when the script rules of the run pass 600 seconds': { fixed: 600_000, measured: { linux: 600_156 } },
  'tests/limits/large.nightly.test.ts > test 252: kill -9 at a random moment of 50 reviews leaves a verdicts file that parses, and the next run passes': { fixed: 0, measured: { linux: 8_030 } },
  'tests/limits/large.nightly.test.ts > test 255: S1-1, a step that never ends, typing against a content pattern that backtracks, ends as step-too-slow after 30 seconds': { fixed: 30_000, measured: { linux: 30_237 } },
  'tests/limits/large.nightly.test.ts > test 259: a git that never answers ends as step-too-slow after 30 seconds, and git with it': { fixed: 30_000, measured: { linux: 30_193 } },
  'tests/limits/large.nightly.test.ts > test 269: explain of a file whose content pattern backtracks names its typing as the step past its limit': { fixed: 30_000, measured: { linux: 30_185 } },
  // A run of the tool per case.
  'tests/contract/codes.test.ts > check-slice §6: usage, not-initialized, already-initialized, no-git and unsupported-environment, in text and in JSON, and the commands their next lines name': { fixed: 0, measured: { linux: 4_153, darwin: 8_162, win32: 14_285 } },
  // A run of the tool per case.
  'tests/contract/codes.test.ts > check-slice §6: law-invalid, config-invalid, rule-missing-file, rule-file-without-entry and type-overlap, in text and in JSON, and the commands their next lines name': { fixed: 0, measured: { darwin: 7_818, win32: 17_627 } },
  // A run of the tool per case.
  'tests/contract/codes.test.ts > check-slice §6: base-unreachable, rule-crashed, parser-failed, internal, link-outside-root, path-unsupported and runner-failed, in text and in JSON, and the commands their next lines name': { fixed: 0, measured: { linux: 4_574, darwin: 9_850, win32: 22_279 } },
  // A run of the tool per case.
  'tests/contract/codes.test.ts > check-slice §6: the reviewer codes, in text and in JSON, and the commands their next lines name': { fixed: 0, measured: { linux: 4_958, darwin: 7_325, win32: 22_535 } },
  // A run of the tool per case.
  'tests/contract/codes.test.ts > check-slice §6: the findings, with their exit codes and the exact text the spec fixes, and the notes of doctor': { fixed: 0, measured: { darwin: 4_710, win32: 15_407 } },
  // The hook deadlines of 25 and 145 seconds (docs/plugin.md) and the SIGTERM 2 seconds into the third hook.
  'tests/deadlines/hook-deadlines.nightly.test.ts > test 163: the deadline, and a hook that is stopped, at the deadlines the plugin ships': { fixed: 172_000, measured: { darwin: 175_080, linux: 174_217, win32: 174_998 } },
  // The session-start and prompt deadlines of 25 and 15 seconds (docs/plugin.md).
  'tests/deadlines/hook-deadlines.nightly.test.ts > R-86: the session-start and prompt hooks each end at their own deadline, at the deadlines the plugin ships': { fixed: 40_000, measured: { darwin: 40_734, linux: 40_201, win32: 41_022 } },
  // The 30 seconds a rule may run (docs/script-rules.md).
  'tests/deadlines/rule-limit.nightly.test.ts > test 24: a rule that hangs is stopped, at the limit the tool ships': { fixed: 30_000, measured: { darwin: 31_335, linux: 30_608, win32: 34_041 } },
  // Two leftovers, each looked for during LEFTOVER_GRACE_MS.
  // A run of the tool per case.
  "tests/security/output-sources.test.ts > I-out-1: a reviewer message cannot forge a line, in the run that asked and from the cache afterwards": { fixed: 0, measured: { win32: 4_545 } },
  // A run of the tool per case.
  'tests/security/output-sources.test.ts > I-out-1: the about text of a type and a rule id cannot forge a line of prime, explain or check': { fixed: 0, measured: { win32: 5_231 } },
  // A run of the tool per case.
  "tests/security/output-sources.test.ts > S1-5: file names cannot forge a line of check, explain or try, and each finding stays one line": { fixed: 0, measured: { win32: 4_316 } },
  // A run of the tool per case.
  "tests/security/runner.test.ts > I-runner-1: a rule reads nothing outside the root and the package at a root path holding *, a comma, a backslash, a space or non-ASCII (test 26, S8-4, S2-8)": { fixed: 0, measured: { darwin: 9_616, linux: 5_312, win32: 20_698 } },
  // A run of the tool per case.
  "tests/security/key-everywhere.test.ts > S3-2: a judged file named with the key shows [key] in check and explain, and the base named with it in its error (I-secret-1)": { fixed: 0, measured: { win32: 4_081 } },
  // A run of the tool per case.
  "tests/security/git-programs.test.ts > S5-14: a submodule whose own config names a filter starts nothing during check, explain and doctor (I-git-1)": { fixed: 0, measured: { win32: 4_485 } },
  // A run of the tool per case.
  "tests/security/git-programs.test.ts > S5-14: prime, explain, doctor and docs start no program that the repository names for git (I-git-1)": { fixed: 0, measured: { win32: 4_544 } },
  // A run of the tool per case.
  "tests/security/linked.test.ts > S5-15: a .lawcheck folder linked to a folder whose law holds a secret shows none of it (I-secret-2)": { fixed: 0, measured: { darwin: 9_029, linux: 8_832, win32: 23_738 } },
  // A run of the tool per case.
  "tests/security/linked.test.ts > S5-15: a .lawcheck/config.yaml linked to a one-line secret shows none of it (I-secret-2)": { fixed: 0, measured: { darwin: 9_957, linux: 8_800, win32: 24_095 } },
  // A run of the tool per case.
  "tests/security/linked.test.ts > S5-15: a .lawcheck/law.yaml linked to a one-line secret shows none of it (I-secret-2)": { fixed: 0, measured: { darwin: 7_780, linux: 6_706, win32: 21_982 } },
  'tests/contract/harness.test.ts > harness-6: a process the run leaves alive fails it, however quickly it left': { fixed: 4_000, measured: { darwin: 4_553, linux: 4_458 } },
  // A run of the tool per case.
  'tests/environments/ci-shapes.test.ts > S7-6: the variables of CI services count as CI, and CI set to an off word does not': { fixed: 0, measured: { darwin: 4_672, win32: 6_940 } },
  // A run of the tool per case.
  'tests/environments/git-faults.test.ts > S7-15: a repository owned by another user gives no-git with the safe.directory command of git, quoted for a POSIX shell, and that command run there lets check through': { fixed: 0, measured: { win32: 4_688 } },
  // The hooks, run in five repository shapes and from two directories each.
  'tests/environments/hook-shapes.test.ts > I-shape-2: a law broken in the turn is handed back under its header in every repository shape': { fixed: 0, measured: { darwin: 5_793, win32: 15_323 } },
  // The hooks, run in five repository shapes and from two directories each.
  'tests/environments/hook-shapes.test.ts > I-shape-2: control, a clean change lets the agent finish in every repository shape': { fixed: 0, measured: { darwin: 6_362, win32: 16_679 } },
  // The hooks, run in five repository shapes and from two directories each.
  'tests/environments/hook-shapes.test.ts > I-shape-2: the hook after an edit hands back a breach in every repository shape': { fixed: 0, measured: { darwin: 4_598, win32: 12_876 } },
  // The hooks, run in five repository shapes and from two directories each.
  'tests/environments/hook-shapes.test.ts > I-shape-2: the session start gives the primer in every repository shape': { fixed: 0, measured: { darwin: 4_244, win32: 12_435 } },
  // The hooks, run in five repository shapes and from two directories each.
  'tests/environments/hook-shapes.test.ts > S6-1: a check before finishing that cannot take its snapshot says so': { fixed: 0, measured: { darwin: 4_469, win32: 8_923 } },
  // The hooks, run in five repository shapes and from two directories each.
  'tests/environments/hook-shapes.test.ts > S6-1: the check before finishing hands back a breach written in the turn, in every repository shape': { fixed: 0, measured: { darwin: 5_963, win32: 16_780 } },
  // A run of the tool per case.
  'tests/environments/refusal.test.ts > R-18: I-env-1, every command but --version, --help and docs refuses an unsupported runtime in its first line, naming it, and doctor leads with the same line': { fixed: 0, measured: { darwin: 8_921, linux: 6_249, win32: 13_184 } },
  // A run of the tool per case.
  'tests/environments/refusal.test.ts > S8-1: a Lawcheck served from an archive of Yarn PnP refuses every command in its first line, and blames no rule file': { fixed: 0, measured: { darwin: 4_807, win32: 4_917 } },
  // A run of the tool per row, in a fresh sample, from two directories.
  'tests/environments/shapes.test.ts > I-shape-1: the core rows of check give the output the spec gives at a root path with a space and a non-ASCII letter': { fixed: 0, measured: { darwin: 11_139, linux: 5_134, win32: 26_169 } },
  // A run of the tool per row, in a fresh sample, from two directories.
  'tests/environments/shapes.test.ts > I-shape-1: the core rows of check give the output the spec gives at a root reached through a symbolic link': { fixed: 0, measured: { darwin: 10_818, linux: 5_067, win32: 27_432 } },
  // A run of the tool per row, in a fresh sample, from two directories.
  'tests/environments/shapes.test.ts > I-shape-1: the core rows of check give the output the spec gives in a linked worktree, from the root and from below it': { fixed: 0, measured: { darwin: 13_459, linux: 6_022, win32: 34_119 } },
  // A run of the tool per row, in a fresh sample, from two directories.
  'tests/environments/shapes.test.ts > I-shape-1: the core rows of check give the output the spec gives with the law at the top, from the root and from below it': { fixed: 0, measured: { darwin: 10_812, linux: 5_431, win32: 35_917 } },
  // A run of the tool per row, in a fresh sample, from two directories.
  'tests/environments/shapes.test.ts > I-shape-1: the core rows of check give the output the spec gives with the law in pkg/ of a monorepo, node_modules hoisted above it': { fixed: 0, measured: { darwin: 14_186, linux: 5_435, win32: 30_518 } },
  // A run of the tool per case.
  'tests/environments/shapes.test.ts > S2-2: control, the same rule loads the same package from a node_modules below the root': { fixed: 0, measured: { darwin: 4_020, win32: 9_298 } },
  // The packing, an install and a run from each shell of the system.
  'tests/environments/systems.test.ts > test 205: the packed tarball, installed globally without the network, starts from every shell of the system and checks the sample': { fixed: 0, measured: { darwin: 4_359, win32: 9_364 } },
  // A run of the tool per case.
  'tests/environments/refusal.test.ts > test 200: below git 2.34 every command but --version, --help and docs refuses in its first line, naming the version': { fixed: 0, measured: { darwin: 4_259 } },
  // The nightly containers of the install and git matrices (tests/environments/matrix.ts): image pulls and package installs over the network take the time, not the tool, so each budget is a bound for its cells on Linux, given as fixed time, and no multiple of a measurement.
  'tests/environments/install.nightly.test.ts > test 206: the install matrix, each package manager on node:24 and node:24-alpine, passes or refuses as the spec says (network)': { fixed: 1_800_000, measured: { linux: 1_800_000 } },
  'tests/environments/install.nightly.test.ts > S8-2: on oven/bun, Bun with no Node, the installed Lawcheck refuses in its first line, and doctor agrees with check (network)': { fixed: 300_000, measured: { linux: 300_000 } },
  'tests/environments/install.nightly.test.ts > S8-3: on node:20 and node:22, npm installs Lawcheck with a warning, and every command refuses in its first line, naming the Node version (network)': { fixed: 600_000, measured: { linux: 600_000 } },
  'tests/environments/install.nightly.test.ts > S8-5: with Yarn 1, check --json through yarn --silent run, as docs/config.md gives it, is one JSON document (network)': { fixed: 600_000, measured: { linux: 600_000 } },
  // The install of the release before the candidate from the npm registry takes the time, not the tool, so the budget is a bound given as fixed time; the test took 4 s where it was written.
  'tests/environments/upgrade.nightly.test.ts > test 1395: the candidate reads what the release before it left in a repository: its passes and its kept failure cost no reviewer call, and its reader cache changes no output (network)': { fixed: 120_000, measured: { linux: 120_000 } },
  // The docs recipes of S7-1 to S7-4: a cell of each package manager runs the workflow of docs/ci.md as a pull request and as a push, and an install of Lawcheck from a tarball in every checkout, over the network, on a runner whose measured times were 98 s, 61 s, 40 s and 33 s. Each budget is twice the longest of those, rounded up to 5 s, given as fixed time.
  'tests/environments/ci-recipes.nightly.test.ts > tests 306 and 307: S7-1, S7-2, S7-3, S7-4, the workflow and the hooks of docs/ci.md (design tests 15 and 16), run as written on npm-lock, as a pull request and as a push (network)': { fixed: 200_000, measured: { linux: 200_000 } },
  'tests/environments/ci-recipes.nightly.test.ts > tests 306 and 307: S7-1, S7-2, S7-3, S7-4, the workflow and the hooks of docs/ci.md (design tests 15 and 16), run as written on npm-nolock, as a pull request and as a push (network)': { fixed: 125_000, measured: { linux: 125_000 } },
  'tests/environments/ci-recipes.nightly.test.ts > tests 306 and 307: S7-1, S7-2, S7-3, S7-4, the workflow and the hooks of docs/ci.md (design tests 15 and 16), run as written on yarn1, as a pull request and as a push (network)': { fixed: 80_000, measured: { linux: 80_000 } },
  'tests/environments/ci-recipes.nightly.test.ts > tests 306 and 307: S7-1, S7-2, S7-3, S7-4, the workflow and the hooks of docs/ci.md (design tests 15 and 16), run as written on pnpm, as a pull request and as a push (network)': { fixed: 70_000, measured: { linux: 70_000 } },
  'tests/environments/git.nightly.test.ts > test 207: the check slice acceptance tests and the security tests pass on the git of ubuntu:22.04, debian:12, ubuntu:24.04 and debian:sid (network)': { fixed: 2_400_000, measured: { linux: 2_400_000 } },
  'tests/environments/ownership.nightly.test.ts > S7-15: in a container whose user does not own the checkout, check names the safe.directory command, and that command lets it through (network)': { fixed: 300_000, measured: { linux: 300_000 } },
  // The longest time of each test on the Windows three-times jobs of the Nightlies 43899819915 to 44102549698 and of the Nightly that release run 44027365971 called (its round 1, as it was cancelled in round 2), every round included; there a system service can stall the disk and the processors for 34 to 55 seconds early in a job, and a test past 8 seconds kept too little of the default budget for it.
  'tests/contract/codes.test.ts > tests 232, 233, 236, 241 and 277: file-too-large, text-too-large, too-many-findings, file-unwritable and memory-too-large, in text and in JSON, and the commands their next lines name': { fixed: 0, measured: { win32: 23_265 } },
  'tests/security/output.test.ts > I-out-1: no file name, message or base forges a line or puts a forbidden character into text output, and one finding is one line': { fixed: 0, measured: { win32: 11_160 } },
  'tests/security/output.test.ts > I-out-1: an error message the tool did not write stays on one line of text output': { fixed: 0, measured: { win32: 10_821 } },
  "tests/contract/shards-merge.test.ts > question 95: when the call that reads the start of the run fails, the merge says so and gives the shards' time, and its verdict is the tests' verdict, as when the call works": { fixed: 0, measured: { win32: 10_312 } },
  'tests/security/runner.test.ts > R-98: a rule reads no SQLite database outside the root and writes none through node:sqlite, by any route to the module': { fixed: 0, measured: { win32: 10_057 } },
  'tests/environments/shapes.test.ts > R-101: a package of a pnpm workspace in the store below node_modules/.pnpm is named by its own name in the next line, a scoped one with its scope': { fixed: 0, measured: { win32: 8_939 } },
  'tests/environments/shapes.test.ts > S2-2: a rule that imports a package from a node_modules above the root is refused in words that name the limit, never a flag': { fixed: 0, measured: { win32: 17_189 } },
  'tests/security/secrets.test.ts > S3-2: a key in the environment of claude-code appears in no output, file or temporary file, with claude in mode answer (I-secret-1)': { fixed: 0, measured: { win32: 13_953 } },
  'tests/security/secrets.test.ts > S3-2: a key in the environment of claude-code appears in no output, file or temporary file, with claude in mode raw (I-secret-1)': { fixed: 0, measured: { win32: 12_289 } },
  'tests/security/secrets.test.ts > S3-2: claude that prints the keys of its environment shows them as [key], with claude in mode echo-answer (I-secret-1)': { fixed: 0, measured: { win32: 12_054 } },
  'tests/security/secrets.test.ts > S3-2: claude that prints the keys of its environment shows them as [key], with claude in mode echo-error (I-secret-1)': { fixed: 0, measured: { win32: 11_527 } },
  'tests/security/secrets.test.ts > S3-2: a key in the environment of claude-code appears in no output, file or temporary file, with claude in mode error (I-secret-1)': { fixed: 0, measured: { win32: 11_254 } },
  'tests/security/secrets.test.ts > S3-2: a key in the environment of claude-code appears in no output, file or temporary file, with claude in mode boom (I-secret-1)': { fixed: 0, measured: { win32: 10_395 } },
  'tests/security/secrets.test.ts > S3-2: the key of openai-compatible appears in no output, file, temporary file or request but its own header, for a reply that is 429 then pass (I-secret-1)': { fixed: 2_000, measured: { win32: 10_052 } },
  "tests/security/key-forms.test.ts > S3-2: claude-code with the key \"k\\\"e\\\\y-1x\" in its environment: the answer is read, and the key is replaced in its message (I-secret-1)": { fixed: 0, measured: { win32: 9_952 } },
  'tests/environments/refusal.test.ts > test 201: control, the same copy with a sound runner judges the rules': { fixed: 0, measured: { win32: 9_054 } },
  'tests/limits/reviews.test.ts > test 242: S3-8, a review whose .lawcheck/.local cannot be written fails before the first call': { fixed: 0, measured: { win32: 8_589 } },
  "tests/security/links.test.ts > I-runner-1: an untracked link is the local user's own and does not stop the run": { fixed: 0, measured: { win32: 8_411 } },
  'tests/security/secrets.test.ts > S3-2: a key in the environment of claude-code appears in no output, file or temporary file, with claude in mode expired (I-secret-1)': { fixed: 0, measured: { win32: 8_348 } },
  'tests/security/secrets.test.ts > S3-2: the key of anthropic appears in no output, file, temporary file or request but its own header, for a reply that is 429 then pass (I-secret-1)': { fixed: 2_000, measured: { win32: 8_112 } },
  'tests/security/secrets.test.ts > S3-2: the key of openai-compatible appears in no output, file, temporary file or request but its own header, for a reply that is bad answer twice (I-secret-1)': { fixed: 0, measured: { win32: 8_002 } },
  'tests/contract/order.test.ts > R-57: the tests of a file run in the order of the seed, the same order for the same seed, and in definition order without one': { fixed: 0, measured: { win32: 7_982 } },
  'tests/security/links.test.ts > I-runner-1: a tracked link that leads outside the root stops the run before any rule runs, naming the link': { fixed: 0, measured: { win32: 7_979 } },
  'tests/environments/refusal.test.ts > test 210: doctor fails its config row when the runner the config names has no program on the PATH, and names it when it has': { fixed: 0, measured: { win32: 7_962 } },
  'tests/security/secrets.test.ts > S3-2: the key of anthropic appears in no output, file, temporary file or request but its own header, for a reply that is 401 (I-secret-1)': { fixed: 0, measured: { win32: 7_940 } },
  'tests/environments/ci-shapes.test.ts > R-48: the clone of the no-base case has no origin/HEAD, whichever git made it, so the job is refused for its missing base': { fixed: 0, measured: { win32: 7_935 } },
  'tests/security/secrets.test.ts > S3-2: the key of openai-compatible appears in no output, file, temporary file or request but its own header, for a reply that is 500 HTML (I-secret-1)': { fixed: 0, measured: { win32: 7_932 } },
  'tests/security/secrets.test.ts > S3-2: the key of openai-compatible appears in no output, file, temporary file or request but its own header, for a reply that is closed connection (I-secret-1)': { fixed: 0, measured: { win32: 7_894 } },
  'tests/security/secrets.test.ts > S3-2: the key of openai-compatible appears in no output, file, temporary file or request but its own header, for a reply that is 401 (I-secret-1)': { fixed: 0, measured: { win32: 7_872 } },
  'tests/security/start.test.ts > I-start-1: under runner npx and pnpm the hooks start no program of the repository through a relative PATH entry': { fixed: 0, measured: { win32: 7_816 } },
  'tests/environments/refusal.test.ts > R-32: I-env-1, Node with --permission in NODE_OPTIONS, given the entry by its own path as the Windows shims give it, gets the refusal and no stack trace': { fixed: 0, measured: { win32: 7_750 } },
  'tests/security/secrets.test.ts > S3-2: the key of openai-compatible appears in no output, file, temporary file or request but its own header, for a reply that is pass (I-secret-1)': { fixed: 0, measured: { win32: 7_732 } },
  'tests/security/links.test.ts > I-runner-1: a tracked link that stays inside the root does not stop the run': { fixed: 0, measured: { win32: 7_730 } },
  'tests/security/secrets.test.ts > S3-2: claude that prints the keys of its environment shows them as [key], with claude in mode echo-stderr (I-secret-1)': { fixed: 0, measured: { win32: 7_677 } },
  'tests/security/secrets.test.ts > S3-2: a reply of anthropic that echoes the key shows it as [key] in every output and file, for 429 then a 403 that names the key (I-secret-1)': { fixed: 2_000, measured: { win32: 7_606 } },
  'tests/security/secrets.test.ts > S3-2: the key of openai-compatible appears in no output, file, temporary file or request but its own header, for a reply that is fail (I-secret-1)': { fixed: 0, measured: { win32: 7_551 } },
  "tests/guard/guard.test.ts > question 95: the suite guard, an owner's row that lands alone is refused for what is wrong with the row itself": { fixed: 0, measured: { win32: 7_351 } },
  'tests/security/secrets.test.ts > S3-2: a reply of openai-compatible that echoes the key shows it as [key] in every output and file, for 429 then a 403 that names the key (I-secret-1)': { fixed: 2_000, measured: { win32: 7_314 } },
  'tests/properties/law.test.ts > I-law-1: any text as law.yaml is a law or law-invalid at a line of the file': { fixed: 0, measured: { win32: 7_185 } },
  "tests/environments/refusal.test.ts > S8-1: control, a Lawcheck installed outside Plug'n'Play and started from a project that uses it judges the rules": { fixed: 0, measured: { win32: 7_084 } },
  'tests/contract/harness-starts.test.ts > question 95: harness: the packed tarball starts as the package bin, and nothing else starts Lawcheck as a program': { fixed: 0, measured: { win32: 7_079 } },
  'tests/limits/memory.test.ts > test 277: a file read only for what it declares that takes too much memory names the step the user can take': { fixed: 0, measured: { win32: 6_765 } },
  "tests/security/output-sources.test.ts > I-out-1: what a script rule prints on its own streams reaches the tool's standard error through the same escapes": { fixed: 0, measured: { win32: 6_570 } },
  'tests/security/secrets.test.ts > S3-2: the key of anthropic appears in no output, file, temporary file or request but its own header, for a reply that is fail (I-secret-1)': { fixed: 0, measured: { win32: 6_559 } },
  'tests/limits/reviews.test.ts > test 271: a review whose passes would push .lawcheck/verdicts past 16 MiB is refused before its first call': { fixed: 0, measured: { win32: 6_540 } },
  "tests/guard/guard.test.ts > question 95: the suite guard, an owner's row on the base covers only the change it approves, so a later change of the same paths is refused": { fixed: 0, measured: { win32: 6_483 } },
  'tests/environments/shapes.test.ts > I-out-1: a line a rule prints with CRLF reaches standard error as that line, with no carriage return shown': { fixed: 0, measured: { win32: 6_319 } },
  'tests/limits/sizes.test.ts > test 275: a file past the uses limit outside the change is debt, and one read only for what it declares is named, since the uses of it are not judged': { fixed: 0, measured: { win32: 6_296 } },
  'tests/security/secrets.test.ts > S3-2: a reply of anthropic that echoes the key shows it as [key] in every output and file, for fail whose message holds the key (I-secret-1)': { fixed: 0, measured: { win32: 6_200 } },
  'tests/environments/ci-shapes.test.ts > S7-6: a depth-1 clone of a branch with no base fails every file outside CI, as the spec says, and a plain check refuses in CI with the ways out (question 87)': { fixed: 0, measured: { win32: 6_199 } },
  'tests/guard/guard.test.ts > question 95: the suite guard, the judge is the guard of the base, so a branch that edits its own guard is still refused': { fixed: 0, measured: { win32: 6_168 } },
  'tests/guard/guard.test.ts > question 95: the suite guard, case refused-platform-promise-skipped-elsewhere': { fixed: 0, measured: { win32: 6_156 } },
  'tests/security/secrets.test.ts > S3-2: a reply of anthropic that echoes the key shows it as [key] in every output and file, for pass with the key in prose (I-secret-1)': { fixed: 0, measured: { win32: 6_149 } },
  'tests/security/secrets.test.ts > S3-2: the key of anthropic appears in no output, file, temporary file or request but its own header, for a reply that is pass (I-secret-1)': { fixed: 0, measured: { win32: 6_142 } },
  'tests/limits/sizes.test.ts > test 231: S1-4, S5-2, a text file of 600 MB is file-too-large with its path, in check, doctor, explain and try': { fixed: 0, measured: { win32: 6_140 } },
  'tests/contract/harness.test.ts > harness-7: a change of git state fails the run, except the files its command writes by contract': { fixed: 0, measured: { win32: 5_974 } },
  'tests/environments/ci-shapes.test.ts > S7-5: a depth-1 clone given its base names the shallow clone and the fetch that fixes it; that fetch gives the right result': { fixed: 0, measured: { win32: 5_925 } },
  'tests/security/secrets.test.ts > S3-2: a reply of anthropic that echoes the key shows it as [key] in every output and file, for no verdict holding the key (I-secret-1)': { fixed: 0, measured: { win32: 5_706 } },
  'tests/limits/findings.test.ts > test 268: a message of 4,096 characters outside the first plane is a finding, and one more character crashes the rule': { fixed: 0, measured: { win32: 5_658 } },
  'tests/security/secrets.test.ts > S3-2: the key of anthropic appears in no output, file, temporary file or request but its own header, for a reply that is bad answer twice (I-secret-1)': { fixed: 0, measured: { win32: 5_577 } },
  'tests/security/secrets.test.ts > S3-2: the key of anthropic appears in no output, file, temporary file or request but its own header, for a reply that is 500 HTML (I-secret-1)': { fixed: 0, measured: { win32: 5_563 } },
  'tests/security/secrets.test.ts > S3-2: the key of anthropic appears in no output, file, temporary file or request but its own header, for a reply that is closed connection (I-secret-1)': { fixed: 0, measured: { win32: 5_546 } },
  'tests/security/secrets.test.ts > S3-2: a reply of anthropic that echoes the key shows it as [key] in every output and file, for 401 that names the key (I-secret-1)': { fixed: 0, measured: { win32: 5_537 } },
  "tests/guard/guard.test.ts > question 95: the suite guard, an owner's row lands alone first, and the change it approves passes once the row is on the base": { fixed: 0, measured: { win32: 5_514 } },
  'tests/security/git-programs.test.ts > R-22: S5-14, check and try start no program that the repository names for git, and still see the change (I-git-1)': { fixed: 0, measured: { win32: 5_506 } },
  'tests/guard/guard.test.ts > question 95: the suite guard, case accepted-guard-by-owner': { fixed: 0, measured: { win32: 5_411 } },
  'tests/security/secrets.test.ts > S3-2: a reply of openai-compatible that echoes the key shows it as [key] in every output and file, for no verdict holding the key (I-secret-1)': { fixed: 0, measured: { win32: 5_287 } },
  'tests/environments/ci-shapes.test.ts > S7-6: doctor agrees with check in a CI job with no base': { fixed: 0, measured: { win32: 5_232 } },
  'tests/security/secrets.test.ts > S3-2: a reply of openai-compatible that echoes the key shows it as [key] in every output and file, for 401 that names the key (I-secret-1)': { fixed: 0, measured: { win32: 5_198 } },
  'tests/security/key-everywhere.test.ts > S3-2: a rule message that quotes a line holding the key shows [key], in text, JSON and try (I-secret-1)': { fixed: 0, measured: { win32: 5_183 } },
  'tests/environments/ci-shapes.test.ts > S7-6: --full needs no base, so it judges every file in CI as it does elsewhere': { fixed: 0, measured: { win32: 5_179 } },
  'tests/security/secrets.test.ts > S3-2: a reply of openai-compatible that echoes the key shows it as [key] in every output and file, for pass with the key in prose (I-secret-1)': { fixed: 0, measured: { win32: 5_152 } },
  'tests/guard/guard.test.ts > question 95: the suite guard, an anchor that does not exist, and one this change does not touch, are named as such': { fixed: 0, measured: { win32: 5_149 } },
  'tests/security/secrets.test.ts > S3-2: a reply of openai-compatible that echoes the key shows it as [key] in every output and file, for fail whose message holds the key (I-secret-1)': { fixed: 0, measured: { win32: 5_145 } },
  'tests/environments/refusal.test.ts > R-114: test 201, what a runner that did not start printed reaches standard error when it comes after the runner has ended': { fixed: 2_000, measured: { win32: 5_141 } },
  'tests/environments/refusal.test.ts > S8-2: on Bun with no node on the PATH a check names Bun in its first line, and says to install Node beside it': { fixed: 0, measured: { win32: 5_055 } },
  'tests/limits/signals.test.ts > test 270: a worker slow to start is no step past its limit, since the watch starts with the command': { fixed: 2_000, measured: { win32: 5_016 } },
  'tests/environments/git-faults.test.ts > R-1: a repository whose HEAD git cannot read gives no-git that sends the user to repair it, and the repair lets check through': { fixed: 0, measured: { win32: 4_889 } },
  'tests/guard/guard.test.ts > question 95: the suite guard, a record of an owner kind that the branch brings is refused, whoever it names': { fixed: 0, measured: { win32: 4_876 } },
  'tests/security/links.test.ts > I-runner-1: a tracked link inside a submodule that leads outside the root is refused': { fixed: 0, measured: { win32: 4_801 } },
  'tests/guard/guard.test.ts > question 95: the suite guard, case accepted-expected-ruling': { fixed: 0, measured: { win32: 4_786 } },
  'tests/guard/guard.test.ts > question 95: the suite guard, case refused-expected-wrong-kind': { fixed: 0, measured: { win32: 4_775 } },
  'tests/security/git-programs.test.ts > S5-14: init starts no program that the repository names for git (I-git-1)': { fixed: 0, measured: { win32: 4_726 } },
  'tests/limits/reviews.test.ts > test 272: R-84, a pass that would take the verdicts file past 16 MiB when it is written is refused, even after the check before the calls': { fixed: 0, measured: { win32: 4_657 } },
  "tests/security/key-everywhere.test.ts > S3-2: a one-character key changes nothing in a plain check's output (I-secret-1)": { fixed: 0, measured: { win32: 4_656 } },
  'tests/security/output-sources.test.ts > I-out-1: a rule message cannot forge a line of check or try, in text or JSON': { fixed: 0, measured: { win32: 4_653 } },
  'tests/security/output-sources.test.ts > I-out-1: an error text from the reviewer endpoint cannot forge a line of check or doctor': { fixed: 0, measured: { win32: 4_643 } },
  'tests/guard/guard.test.ts > question 95: the suite guard, case refused-platform-test-narrowed': { fixed: 0, measured: { win32: 4_621 } },
  'tests/limits/reviews-locks.test.ts > test 261: a lock left by a run that ended, whose pid now names a live process, is taken over before the first call': { fixed: 0, measured: { win32: 4_588 } },
  "tests/environments/refusal.test.ts > test 201: a runner Node cannot start with its flags is runner-failed, with Node's words, and never rule-crashed on a rule file": { fixed: 0, measured: { win32: 4_570 } },
  'tests/guard/guard.test.ts > question 95: the suite guard, case accepted-threshold-by-owner': { fixed: 0, measured: { win32: 4_508 } },
  'tests/environments/ci-shapes.test.ts > test 208: a detached merge ref of a pull request, checked against its base, gives the change of the pull request': { fixed: 0, measured: { win32: 4_465 } },
  'tests/environments/refusal.test.ts > I-env-1: control, posed as Node 24 the same commands answer': { fixed: 0, measured: { win32: 4_456 } },
  'tests/security/key-everywhere.test.ts > S3-2: what a script rule prints holding the key reaches standard error as [key] (I-secret-1)': { fixed: 0, measured: { win32: 4_425 } },
  'tests/environments/ci-shapes.test.ts > S7-5: the same clone with the base fetched at depth 1 names the shallow clone, and the fetch it names gives the right result': { fixed: 0, measured: { win32: 4_420 } },
  "tests/security/key-everywhere.test.ts > S3-2: a key that is a word of Lawcheck's own output leaves that output as it is; only the text from outside shows [key] (I-secret-1)": { fixed: 0, measured: { win32: 4_343 } },
  'tests/guard/guard.test.ts > question 95: the suite guard, case refused-platform-skip-added': { fixed: 0, measured: { win32: 4_305 } },
  'tests/guard/guard.test.ts > question 95: the suite guard, case refused-self-law-unsorted-grows': { fixed: 0, measured: { win32: 4_299 } },
  'tests/guard/guard.test.ts > question 95: the suite guard, case refused-platform-promise-added-unlisted': { fixed: 0, measured: { win32: 4_250 } },
  'tests/security/output-sources.test.ts > I-out-1: a config value cannot forge a line of check or doctor': { fixed: 0, measured: { win32: 4_192 } },
  'tests/environments/ci-shapes.test.ts > test 209: a push with an empty base ref names the empty branch name, and a push of a new branch names the commit of zeros': { fixed: 0, measured: { win32: 4_168 } },
  'tests/security/start.test.ts > I-start-1: check, a review through claude-code and the hooks start no program that lies in the repository, through a relative PATH entry or the current folder': { fixed: 0, measured: { win32: 4_163 } },
  'tests/limits/findings.test.ts > test 256: 60,000 findings with a line cost time in proportion to their count': { fixed: 0, measured: { win32: 4_123 } },
  'tests/guard/guard.test.ts > question 95: the suite guard, case refused-platform-promise-dropped': { fixed: 0, measured: { win32: 4_094 } },
  'tests/guard/guard.test.ts > question 95: the suite guard, who may approve each kind is configuration': { fixed: 0, measured: { win32: 4_026 } },
  'tests/security/frame-review.test.ts > S3-1: check --review records no pass for close-why.ts with a reviewer that takes every separator for a line end': { fixed: 0, measured: { win32: 4_026 } },
  'tests/guard/guard.test.ts > question 95: the suite guard, case accepted-test-removed-with-row': { fixed: 0, measured: { win32: 4_025 } },
  'tests/guard/guard.test.ts > question 95: the suite guard, case refused-self-law-waiver-added': { fixed: 0, measured: { win32: 4_001 } },
  // Not the longest time measured, which is 384 s for 83 entries on Nightly run 45817348237, 4.6 s each: the test grows with the list, and SLOW_MARGIN times that would let it hang for two hours. This gives 840 s, the time of about 180 entries.
  'tests/sabotage/sabotage.nightly.test.ts > question 95: the sabotage list, every break of the list turns its test red': { fixed: 0, measured: { linux: 42_000 } },

  // The longest time on the Windows three-times jobs: for the CI page, of the Nightly 45057543660, the first where its scenario passed its assertions on Windows; for the adopt page, of the Nightlies 45049413622 and 45057543660. Every round included.
  'tests/contract/docs-examples.test.ts > test 432: the scenario of docs/ci.md runs the blocks it claims, and each output the page shows is the one the tool prints, byte for byte': { fixed: 0, measured: { win32: 30_216 } },
  'tests/contract/docs-examples.test.ts > test 432: the scenario of docs/adopt-in-an-existing-repository.md runs the blocks it claims, and each output the page shows is the one the tool prints, byte for byte': { fixed: 0, measured: { win32: 13_265 } },
};
