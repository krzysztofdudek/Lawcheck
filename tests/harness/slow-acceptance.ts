import type { Slow } from '../numbers.ts';

export const SLOW_TESTS: Record<string, Slow> = {
  // A check per counted run of the committed trial.
  'tests/acceptance/agent-result.test.ts > test 181: the committed result of the trial': { fixed: 0, measured: { darwin: 20_939, linux: 10_314, win32: 53_052 } },
  // A run of the tool per case.
  'tests/acceptance/cli.test.ts > test 38: the base': { fixed: 0, measured: { win32: 4_385 } },
  // A run of the tool per case.
  'tests/acceptance/doctor.test.ts > test 133: a change of the law, in doctor and in check': { fixed: 0, measured: { win32: 7_727 } },
  // A run of the tool per case.
  'tests/acceptance/doctor.test.ts > test 136: the reviewer check': { fixed: 0, measured: { darwin: 6_453, linux: 5_012, win32: 11_175 } },
  // A run of the tool per case.
  'tests/acceptance/doctor.test.ts > test 137: types, unread files and a broken grammar': { fixed: 0, measured: { win32: 4_456 } },
  // A run of the tool per case.
  'tests/acceptance/explain.test.ts > test 111: the state of each review, and no request': { fixed: 0, measured: { win32: 6_164 } },
  // A run of the tool per case.
  'tests/acceptance/languages.test.ts > test 88: one use from domain to app in each language': { fixed: 0, measured: { darwin: 7_032, win32: 5_044 } },
  // A run of the tool per case.
  'tests/acceptance/law.test.ts > test 18: each break of the law is law-invalid': { fixed: 0, measured: { darwin: 6_252, win32: 12_356 } },
  // A run of the tool per case.
  'tests/acceptance/law.test.ts > test 20: rule files': { fixed: 0, measured: { win32: 4_828 } },
  // A run of the tool per case.
  'tests/acceptance/paths.test.ts > test 149: the runner key in the config': { fixed: 0, measured: { darwin: 5_622, win32: 15_536 } },
  // A run of the tool per case.
  'tests/acceptance/paths.test.ts > test 150: prime names the command of the runner': { fixed: 0, measured: { win32: 5_811 } },
  // A run of the tool per case.
  'tests/acceptance/plugin-session.test.ts > test 154: the session start gives prime at the root, for every source': { fixed: 0, measured: { win32: 4_659 } },
  // A run of the tool per case.
  'tests/acceptance/plugin-session.test.ts > test 158: every runner starts the same Lawcheck with its own words': { fixed: 0, measured: { darwin: 9_922, linux: 7_839, win32: 19_425 } },
  // A run of the tool per case.
  'tests/acceptance/plugin-session.test.ts > test 160: edits that pass, and inputs the hook leaves alone': { fixed: 0, measured: { win32: 16_411 } },
  // The test deadlines of the edit and stop hooks, 3 and 4 seconds, and on Linux and macOS the SIGKILL 2 seconds after SIGTERM.
  'tests/acceptance/plugin.test.ts > test 163: the deadline, and a hook that is stopped': { fixed: 7_000, measured: { linux: 9_515, win32: 8_375 } },
  // The test deadlines of the session-start and prompt hooks, 5 and 6 seconds.
  'tests/acceptance/plugin.test.ts > R-86: the session-start and prompt hooks each end at their own deadline': { fixed: 11_000, measured: { linux: 11_817, win32: 13_487 } },
  // Three waits of PAST_USER_SET_MS past the deadline of 1 second the variable would set (session-start and edit at once, prompt, stop).
  'tests/acceptance/plugin.test.ts > R-87: the hook a user runs keeps its shipped deadline for every event when the variable of the test entry is set': { fixed: 7_500, measured: { linux: 9_447, win32: 16_939 } },
  // A run of the tool per case.
  'tests/acceptance/plugin-turns.test.ts > test 166 and 167: the hand-back, and the guard': { fixed: 0, measured: { darwin: 8_965, win32: 14_528 } },
  // A run of the tool per case.
  'tests/acceptance/plugin-turns.test.ts > test 169: what counts as changed in the turn': { fixed: 0, measured: { darwin: 7_137, win32: 22_195 } },
  // One 429, answered after 2 seconds (docs/providers.md).
  'tests/acceptance/providers.test.ts > test 57: what the HTTP reviewer answers': { fixed: 2_000, measured: { darwin: 7_372, linux: 5_364, win32: 26_763 } },
  // A run of the tool per case.
  'tests/acceptance/providers.test.ts > test 60: at most reviewer.parallel requests are in flight': { fixed: 0, measured: { win32: 4_477 } },
  // A run of the tool per case.
  'tests/acceptance/providers.test.ts > test 61: the cap on calls': { fixed: 0, measured: { darwin: 5_942, win32: 19_361 } },
  // A run of the tool per case.
  'tests/acceptance/reviewer-config.test.ts > test 64: the endpoint and the key come from the environment': { fixed: 0, measured: { win32: 15_317 } },
  // A run of the tool per case.
  'tests/acceptance/providers.test.ts > test 65: anthropic': { fixed: 0, measured: { win32: 6_356 } },
  // A run of the tool per case.
  'tests/acceptance/claude-code.test.ts > test 66: claude-code': { fixed: 0, measured: { darwin: 5_715, win32: 10_952 } },
  // reviewer.timeout of 1 second, then SIGKILL 5 seconds after the SIGTERM.
  'tests/acceptance/claude-code.test.ts > test 67: claude-code past its timeout, and the tool killed': { fixed: 6_000, measured: { darwin: 10_541, linux: 7_770, win32: 18_254 } },
  // A run of the tool per case.
  'tests/acceptance/reviewer-law.test.ts > test 68: config-invalid': { fixed: 0, measured: { win32: 47_615 } },
  // A run of the tool per case.
  'tests/acceptance/reviewer-law.test.ts > test 69: the kind of a rule and its context': { fixed: 0, measured: { win32: 26_271 } },
  // A run of the tool per case.
  'tests/acceptance/reviewer-verdicts.test.ts > test 70: what re-opens a verdict': { fixed: 0, measured: { win32: 13_666 } },
  // A run of the tool per case.
  'tests/acceptance/reviewer.test.ts > test 56: a bad answer is asked once more, then fails the run': { fixed: 0, measured: { darwin: 8_697, win32: 20_651 } },
  // Two calls of RULE_CALL_MS under the test limit of 3 seconds.
  'tests/acceptance/rules.test.ts > R-85: each call of a rule has the whole limit, so two calls that are each inside it pass however long they take together': { fixed: 4_000, measured: { linux: 4_438, win32: 6_710 } },
  // A run of the tool per case.
  'tests/acceptance/rules.test.ts > test 21: each broken answer crashes the rule': { fixed: 0, measured: { win32: 7_512 } },
  // The test limit of 3 seconds a rule may run, in place of 30.
  'tests/acceptance/rules.test.ts > test 24: a rule that hangs is stopped': { fixed: 3_000, measured: { win32: 5_717 } },
  // 300 requests to the fake reviewer.
  'tests/acceptance/stability.test.ts > test 76: the measurement against the fake': { fixed: 0, measured: { darwin: 11_934, linux: 6_267, win32: 17_482 } },
  // STABILITY_RUNS runs of 30 calls of the fake claude, each a process; on Windows ten runs took 116.8 s, so it makes two there.
  'tests/acceptance/stability.test.ts > test 76: the measurement through claude-code': { fixed: 0, measured: { darwin: 24_945, linux: 18_719, win32: 25_624 } },
  // Four runs of the stability script, each starting the tool for 30 reviews.
  'tests/acceptance/stability.test.ts > test 77: the measurement refuses to run, and its result holds the key only as [key]': { fixed: 0, measured: { darwin: 20_324, linux: 10_634, win32: 44_728 } },
  // A run of the tool per case.
  'tests/acceptance/try.test.ts > test 122: usage': { fixed: 0, measured: { win32: 4_203 } },
  // A run of the tool per case.
  'tests/acceptance/try-reviewer.test.ts > test 125: what stops a reviewer rule before the first call': { fixed: 0, measured: { win32: 6_932 } },
  // A run of the tool per case.
  'tests/acceptance/uses.test.ts > test 87: may_use values and reserved ids are law-invalid': { fixed: 0, measured: { win32: 8_493 } },
  // A run of the tool per case, and one 429 answered after 2 seconds (docs/providers.md).
  'tests/acceptance/http-answers.test.ts > test 403: what openai answers': { fixed: 2_000, measured: { linux: 5_508, darwin: 12_768, win32: 15_075 } },
  'tests/acceptance/http-answers.test.ts > test 403: what google answers': { fixed: 2_000, measured: { linux: 5_682, darwin: 13_523, win32: 12_891 } },
  'tests/acceptance/http-answers.test.ts > test 403: what ollama answers': { fixed: 2_000, measured: { linux: 6_514, darwin: 10_669, win32: 12_815 } },
  // Four runs of the tool per HTTP provider and two per program.
  'tests/acceptance/http-keys.test.ts > test 404: the key canary': { fixed: 0, measured: { darwin: 18_425, win32: 27_263 } },
  // A run of the tool per provider and per program.
  'tests/acceptance/http-keys.test.ts > test 405: a key under a provider name goes to that provider alone': { fixed: 0, measured: { darwin: 5_010, win32: 7_929 } },
  // A run of the tool per case, each starting the fake program through cmd.exe on Windows. On Linux test 406 takes 11.6 to 17.5 s in every completed CI run since 43918757215, and took 29.1 s in shard 2 of CI run 44116929952, attempt 1, on Node 24.0.0.
  'tests/acceptance/program-providers.test.ts > test 406: codex': { fixed: 0, measured: { linux: 29_147, darwin: 11_854, win32: 64_931 } },
  'tests/acceptance/program-providers.test.ts > test 407: gemini-cli': { fixed: 0, measured: { linux: 5_194, darwin: 12_728, win32: 63_443 } },
  'tests/acceptance/program-providers.test.ts > test 408: copilot-cli': { fixed: 0, measured: { linux: 6_455, darwin: 12_112, win32: 86_831 } },
  // STABILITY_PROVIDER_RUNS runs of 30 calls through each fake, a process per call of a program.
  'tests/acceptance/stability.test.ts > test 410: the measurement through ollama, codex and copilot-cli': { fixed: 0, measured: { linux: 6_606, darwin: 26_998, win32: 52_639 } },
  // A 429 after 2.5 seconds, then a dropped connection after 2.5 seconds and a resend held to the 0.5 seconds left of a timeout of 3 (test 411).
  'tests/acceptance/http-keys.test.ts > test 411: the timeout bounds a request and its resend': { fixed: 5_500, measured: { linux: 5_769, darwin: 6_875, win32: 7_131 } },
  'tests/acceptance/waivers.test.ts > test 33: a waiver of an unknown rule': { fixed: 0, measured: { win32: 20_350 } },
  'tests/acceptance/reviewer.test.ts > test 55: each form of a good answer': { fixed: 0, measured: { win32: 16_453 } },
  'tests/acceptance/self-law-process.test.ts > question 160: no-import-cycles, a circle of value imports is found on each file of it; a type-only import closes no circle': { fixed: 0, measured: { win32: 15_275 } },
  'tests/acceptance/reviewer-verdicts.test.ts > R-97: a pass recorded while the waiver counted is no pass once the type sets waivers: false, in check, check of a named file, explain and --review': { fixed: 0, measured: { win32: 15_130 } },
  'tests/acceptance/uses-grammars.test.ts > test 90: a grammar that cannot be loaded stops the run': { fixed: 0, measured: { win32: 15_012 } },
  'tests/acceptance/law-change.test.ts > test 300: S7-3, a rule taken off a type while the change breaks it is said in plain words, and the exit code stays': { fixed: 0, measured: { win32: 12_376 } },
  'tests/acceptance/providers.test.ts > test 62: a prompt larger than reviewer.max_chars is never sent': { fixed: 0, measured: { win32: 14_877 } },
  'tests/acceptance/paths.test.ts > test 143: directories, patterns, a file twice, an untyped file, files that select nothing, and a name that starts with -': { fixed: 0, measured: { win32: 11_583 } },
  'tests/acceptance/uses-grammars.test.ts > test 89: no grammar is loaded where no list reaches, and only the grammars a run parses': { fixed: 0, measured: { win32: 11_275 } },
  'tests/acceptance/reviewer-config.test.ts > test 63: no reviewer set': { fixed: 0, measured: { win32: 12_233 } },
  'tests/acceptance/plugin-session.test.ts > test 162: the two switches': { fixed: 0, measured: { win32: 11_228 } },
  'tests/acceptance/http-keys.test.ts > test 412: doctor asks the Ollama server whether it is there, and names its address': { fixed: 0, measured: { win32: 11_219 } },
  'tests/acceptance/http-keys.test.ts > test 413: the next line of a reviewer that cannot be called names the fix': { fixed: 0, measured: { win32: 11_163 } },
  'tests/acceptance/plugin-turns.test.ts > test 168: a fix lets the agent finish, and an empty turn checks nothing': { fixed: 0, measured: { win32: 10_836 } },
  'tests/acceptance/reviewer-verdicts.test.ts > test 71: two branches merge their verdicts': { fixed: 0, measured: { win32: 10_648 } },
  'tests/acceptance/hostile.test.ts > S1-14: an edit of a file marked assume-unchanged or skip-worktree is in the change': { fixed: 0, measured: { win32: 10_222 } },
  'tests/acceptance/uses.test.ts > test 86: a waiver of forbidden-use, unused, and of a code that cannot be waived': { fixed: 0, measured: { win32: 9_994 } },
  'tests/acceptance/prime.test.ts > test 103: a law that cannot be read': { fixed: 0, measured: { win32: 9_818 } },
  'tests/acceptance/plugin-notices.test.ts > test 177: no hook asks the reviewer': { fixed: 0, measured: { win32: 9_738 } },
  'tests/acceptance/law-change.test.ts > test 317: S7-3, a waiver the change adds is named in the line, and one the base already had is not': { fixed: 0, measured: { win32: 9_726 } },
  'tests/acceptance/uses.test.ts > test 85: untyped, binary, ignored and outside targets, and what is not read': { fixed: 0, measured: { win32: 8_927 } },
  'tests/acceptance/prime.test.ts > test 104: the budget takes the first step that fits': { fixed: 0, measured: { win32: 8_704 } },
  'tests/acceptance/providers.test.ts > test 59: the first error starts no new review, and what was answered is kept': { fixed: 0, measured: { win32: 8_575 } },
  'tests/acceptance/ci-docs.test.ts > S7-4: the page names the managers, the floors and the refusal of a plain check with no base in CI, and the code does what it says (report S8)': { fixed: 0, measured: { win32: 8_495 } },
  'tests/acceptance/reviewer.test.ts > test 49: a clone with no reviewer reads the committed verdict; CRLF keeps it, an edit loses it': { fixed: 0, measured: { win32: 8_290 } },
  'tests/acceptance/providers.test.ts > test 93: a key an HTTP header cannot carry stops the run before any call': { fixed: 0, measured: { win32: 8_269 } },
  'tests/acceptance/waivers.test.ts > test 35: two waivers in comments of other languages': { fixed: 0, measured: { win32: 8_176 } },
  'tests/acceptance/package.test.ts > release-readiness §Package: package: nothing the tarball or the plugin ships holds a test entry, names one or its variable, or changes the shipped limits and deadlines': { fixed: 0, measured: { win32: 8_163 } },
  'tests/acceptance/uses.test.ts > test 83: a forbidden use outside the change is debt': { fixed: 0, measured: { win32: 8_107 } },
  'tests/acceptance/rule-results.test.ts > S2-6: a rule that leaves an interval of ten minutes judges 200 files within the time of a rule that leaves nothing, plus one wait of 2 seconds': { fixed: 2_000, measured: { win32: 8_035 } },
  // The longest time of each test that passed a fifth of TEST_BUDGET_MS with no entry for win32 on the Windows runners of CI: the three-times jobs of the Nightlies 43899819915 to 44255743291 and of the Nightly that release run 44027365971 called, every round included, and the Windows commit jobs of CI runs 43918757215 to 44254948562 and of release runs 44027365971, 44159029678 and 44174812849. In round 1 of Nightly 44255743291 a stall of the machine took test 402 from about 6 to 31.9 seconds, so a test of 4 to 8 seconds is as exposed as one past 8. Fixed waits: R-87 of the rules waits PAST_USER_SET_MS, test 58 a reviewer.timeout of 1 second, R-110 the edit hook's test deadline of 3 seconds and half a second more, R-114 a write 2 seconds after the runner has ended, test 270 a worker held 2 seconds, R-76 looks for a reviewer call for 1 second once the review has reached the lock, and the four tests of tests/security/secrets.test.ts whose reply is first a 429 each wait the 2 seconds before the resend (docs/providers.md).
  'tests/acceptance/http-providers.test.ts > test 402: ollama': { fixed: 0, measured: { win32: 31_906 } },
  'tests/acceptance/init.test.ts > test 99: JSON, usage, and already-initialized as a reserved rule id': { fixed: 0, measured: { win32: 19_941 } },
  'tests/acceptance/languages.test.ts > test 88: debt, every finding and unresolved use of L outside the change': { fixed: 0, measured: { win32: 18_315 } },
  'tests/acceptance/law-change.test.ts > test 301: S7-3, a rule script rewritten to return nothing is named by its file': { fixed: 0, measured: { win32: 13_663 } },
  'tests/acceptance/explain.test.ts > test 107: ignored, symbolic links and binary files': { fixed: 0, measured: { win32: 10_915 } },
  'tests/acceptance/cli.test.ts > test 45: at most 50 finding lines': { fixed: 0, measured: { win32: 9_875 } },
  'tests/acceptance/package.test.ts > release-readiness §Package: package: the tarball holds the licence, the readme, the built tool, its docs and the grammars with their licences, and nothing else': { fixed: 0, measured: { win32: 8_377 } },
  'tests/acceptance/explain.test.ts > test 113: usage': { fixed: 0, measured: { win32: 8_124 } },
  'tests/acceptance/paths.test.ts > test 142: one named file, and its JSON': { fixed: 0, measured: { win32: 8_044 } },
  'tests/acceptance/waivers.test.ts > test 36: waivers outside the change count in the debt heading': { fixed: 0, measured: { win32: 7_958 } },
  'tests/acceptance/init.test.ts > test 97: init refuses where a law already governs, and writes nothing': { fixed: 0, measured: { win32: 7_931 } },
  'tests/acceptance/law-change.test.ts > test 304: S7-3, a change of the config is a change of the law, and a change that ends in exit 2 prints no note': { fixed: 0, measured: { win32: 7_919 } },
  'tests/acceptance/http-providers.test.ts > test 400: openai': { fixed: 0, measured: { win32: 7_898 } },
  'tests/acceptance/http-providers.test.ts > test 401: google': { fixed: 0, measured: { win32: 7_892 } },
  'tests/acceptance/docs.test.ts > test 128: the list of topics, its JSON, and one page, outside git': { fixed: 0, measured: { win32: 7_832 } },
  'tests/acceptance/waivers.test.ts > test 31: a waiver on a line of its own covers the next line': { fixed: 0, measured: { win32: 7_803 } },
  'tests/acceptance/law-change.test.ts > test 318: S7-3, R-75, a changed waivers key is named by the type that writes it, and the types that inherit its value are not': { fixed: 0, measured: { win32: 7_783 } },
  'tests/acceptance/try.test.ts > test 120: a file with no type reaches a rule with type null': { fixed: 0, measured: { win32: 7_765 } },
  'tests/acceptance/law-change.test.ts > R-99: a waiver of forbidden-use that the change adds is named in the line, in text and in JSON, as a waiver of a rule is': { fixed: 0, measured: { win32: 7_741 } },
  'tests/acceptance/self-law-rules.test.ts > question 160: layer-imports, an outside import a row does not hold, and a door taken by another file, are found; what a row holds passes': { fixed: 0, measured: { win32: 7_722 } },
  'tests/acceptance/plugin-turns.test.ts > test 172: a stop without a state': { fixed: 0, measured: { win32: 7_677 } },
  'tests/acceptance/plugin-notices.test.ts > test 176: a background agent keeps the turn open and says so; a background shell does not': { fixed: 0, measured: { win32: 7_483 } },
  'tests/acceptance/plugin-session.test.ts > test 161: a broken law reaches the agent once': { fixed: 0, measured: { win32: 7_469 } },
  'tests/acceptance/cli.test.ts > test 39: no base': { fixed: 0, measured: { win32: 7_426 } },
  'tests/acceptance/first-law-docs.test.ts > test 309: R-7, the first-law page walked top to bottom in a new repository: every command it gives prints, byte for byte, the output the page shows after it': { fixed: 0, measured: { win32: 7_290 } },
  'tests/acceptance/targets.test.ts > dependency-slice §3.1: a name of the same package written without an import is a use': { fixed: 0, measured: { win32: 7_191 } },
  'tests/acceptance/try-reviewer.test.ts > test 124: a pass that try paid for is not recorded': { fixed: 0, measured: { win32: 7_088 } },
  "tests/acceptance/reviewer-verdicts.test.ts > R-97: the verdict line of F' from section 5, written while its waiver counted, passes it under a type that reads waivers and not under one with waivers: false": { fixed: 0, measured: { win32: 7_086 } },
  'tests/acceptance/package.test.ts > release-readiness §Package: package: every shipped grammar is named in the licence file': { fixed: 0, measured: { win32: 7_046 } },
  'tests/acceptance/try-reviewer.test.ts > test 123: a reviewer rule is asked with check prompt, records nothing, and runs dry': { fixed: 0, measured: { win32: 7_016 } },
  'tests/acceptance/rules.test.ts > test 26: the runner stops writes, programs, workers and reads outside': { fixed: 0, measured: { win32: 6_988 } },
  'tests/acceptance/plugin-turns.test.ts > test 173: a broken law, touched by the turn or not': { fixed: 0, measured: { win32: 6_965 } },
  'tests/acceptance/reviewer.test.ts > test 53: a cached failure is asked again only with --again': { fixed: 0, measured: { win32: 6_899 } },
  'tests/acceptance/try-reviewer.test.ts > test 126: JSON of a reviewer rule asked twice': { fixed: 0, measured: { win32: 6_866 } },
  'tests/acceptance/law.test.ts > test 16: types that overlap': { fixed: 0, measured: { win32: 6_862 } },
  'tests/acceptance/plugin.test.ts > R-110: the edit hook given the longest deadline the test entry takes waits for a lawcheck slower than its test deadline, as the test of R-88 needs on a loaded runner': { fixed: 3_500, measured: { win32: 6_718 } },
  'tests/acceptance/hostile.test.ts > S1-9: S5-8, a type that reaches into a submodule is named in a note, and explain and try give the true reason': { fixed: 0, measured: { win32: 6_713 } },
  'tests/acceptance/changes.test.ts > test 13: renames, deletions and staged edits': { fixed: 0, measured: { win32: 6_698 } },
  'tests/acceptance/hostile.test.ts > S1-9: S5-8, a type that reaches into a repository of its own is named in a note, and explain and try give the true reason': { fixed: 0, measured: { win32: 6_629 } },
  'tests/acceptance/waivers.test.ts > test 32: a waiver without a reason': { fixed: 0, measured: { win32: 6_563 } },
  'tests/acceptance/try.test.ts > test 116: a script rule on the files it binds, on a file, and on a file it does not bind': { fixed: 0, measured: { win32: 6_549 } },
  'tests/acceptance/plugin-notices.test.ts > S6-6: a session_id of 5,000 characters keeps its state under its hash, and the hooks go on': { fixed: 0, measured: { win32: 6_491 } },
  'tests/acceptance/explain.test.ts > test 105: explain a file, from a subdirectory, with content, and one that does not exist': { fixed: 0, measured: { win32: 6_429 } },
  'tests/acceptance/plugin-turns.test.ts > test 171: a turn that never reached a stop is checked with the next': { fixed: 0, measured: { win32: 6_398 } },
  'tests/acceptance/paths.test.ts > test 145: a waiver in a named file, and a repository with no commit': { fixed: 0, measured: { win32: 6_341 } },
  'tests/acceptance/program-providers.test.ts > test 409: a copilot inside the folder of the VS Code extension is passed over': { fixed: 0, measured: { win32: 6_251 } },
  "tests/acceptance/waiver-key.test.ts > T6: waivers takes true or false, and a subtype takes its parent's value": { fixed: 0, measured: { win32: 6_232 } },
  "tests/acceptance/reviewer.test.ts > test 48: F' passes, and its pass is recorded": { fixed: 0, measured: { win32: 6_200 } },
  'tests/acceptance/runes-limits.test.ts > test 313: S4-10, a large Java file with syntax errors is parsed on every run and bounded by nothing: the run passes, with no error and no named limit': { fixed: 0, measured: { win32: 6_165 } },
  'tests/acceptance/explain.test.ts > test 114: JSON': { fixed: 0, measured: { win32: 6_152 } },
  'tests/acceptance/self-law-process.test.ts > question 160: own-paths-in-one-place, import.meta outside src/adapters/own-files/ and the tool is found': { fixed: 0, measured: { win32: 6_132 } },
  'tests/acceptance/prime.test.ts > test 100: prime in S, its JSON, and from a subdirectory': { fixed: 0, measured: { win32: 6_130 } },
  'tests/acceptance/paths.test.ts > test 144: paths with the flags of a change, and a path outside the root': { fixed: 0, measured: { win32: 6_064 } },
  'tests/acceptance/uses.test.ts > test 91: may_use: [] forbids every file, the own type included': { fixed: 0, measured: { win32: 6_037 } },
  'tests/acceptance/explain.test.ts > test 112: a directory, the root, a type and a rule': { fixed: 0, measured: { win32: 5_978 } },
  'tests/acceptance/changes.test.ts > test 12: a path with letters outside ASCII': { fixed: 0, measured: { win32: 5_955 } },
  'tests/acceptance/rules.test.ts > test 29: repo.filesOf': { fixed: 0, measured: { win32: 5_939 } },
  'tests/acceptance/law-change.test.ts > test 316: S7-3, a change of the why, the context or the about is named, and a note with no change of meaning says so': { fixed: 0, measured: { win32: 5_808 } },
  'tests/acceptance/try.test.ts > test 117: directories, patterns and their union': { fixed: 0, measured: { win32: 5_789 } },
  'tests/acceptance/reviewer.test.ts > test 47: --review asks once, keeps the failure, and the next plain run reads it': { fixed: 0, measured: { win32: 5_619 } },
  'tests/acceptance/doctor.test.ts > test 140: the usage of the program and of each command': { fixed: 0, measured: { win32: 5_547 } },
  'tests/acceptance/law-change.test.ts > test 302: S7-3, the changes are told in a fixed order, and a law that only gains a note says that': { fixed: 0, measured: { win32: 5_531 } },
  'tests/acceptance/reviewer.test.ts > test 46: a plain run asks nothing and needs no reviewer': { fixed: 0, measured: { win32: 5_476 } },
  'tests/acceptance/reviewer.test.ts > test 54: waivers reach the reviewer through <waived>': { fixed: 0, measured: { win32: 5_439 } },
  'tests/acceptance/rule-results.test.ts > S2-6: a rejection at the top of the module gives the same rule-crashed on one file and on two': { fixed: 0, measured: { win32: 5_384 } },
  'tests/acceptance/providers.test.ts > test 58: a request that passes reviewer.timeout is not sent again': { fixed: 1_000, measured: { win32: 5_344 } },
  'tests/acceptance/try.test.ts > test 121: a rule that throws is rule-crashed': { fixed: 0, measured: { win32: 5_334 } },
  'tests/acceptance/rule-results.test.ts > S2-6: a rejection in a call gives the same rule-crashed on one file and on two': { fixed: 0, measured: { win32: 5_323 } },
  'tests/acceptance/rule-results.test.ts > S2-6: a throw from a timer 40 ms later gives the same rule-crashed on one file and on two': { fixed: 0, measured: { win32: 5_251 } },
  'tests/acceptance/rules.test.ts > check-slice §3: a rule that spins ends with the tool, whatever ends the tool': { fixed: 0, measured: { win32: 5_248 } },
  'tests/acceptance/explain.test.ts > test 115: explain and prime run no rule and send no request': { fixed: 0, measured: { win32: 5_245 } },
  'tests/acceptance/rule-results.test.ts > S2-6: a rejection of an async call left behind gives the same rule-crashed on one file and on two': { fixed: 0, measured: { win32: 5_207 } },
  'tests/acceptance/law-change.test.ts > test 303: S7-3, the line holds five changes and counts the rest; JSON lists all': { fixed: 0, measured: { win32: 5_194 } },
  'tests/acceptance/reviewer-law.test.ts > test 74: the new flags': { fixed: 0, measured: { win32: 5_194 } },
  'tests/acceptance/reviewer.test.ts > test 50: --full lists the missing reviews of the debt': { fixed: 0, measured: { win32: 5_188 } },
  'tests/acceptance/waiver-key.test.ts > T6: a type with waivers: false reads a waiver marker in its files as text': { fixed: 0, measured: { win32: 5_175 } },
  'tests/acceptance/plugin-session.test.ts > test 159: an edit that breaks the law, by Write, by Edit, from another directory, and a notebook': { fixed: 0, measured: { win32: 5_171 } },
  'tests/acceptance/law-change.test.ts > test 315: S7-3, a name in the law folder holding a format character is told as an escape, in text and in JSON': { fixed: 0, measured: { win32: 5_111 } },
  'tests/acceptance/rule-results.test.ts > S2-6: a rejection after a timer and several turns gives the same rule-crashed on one file and on two': { fixed: 0, measured: { win32: 5_104 } },
  'tests/acceptance/rule-results.test.ts > S2-6: a rule that leaves nothing running adds no wait: one file judged by it takes the time of a run that starts no rule, plus starting the runner': { fixed: 0, measured: { win32: 5_104 } },
  'tests/acceptance/paths.test.ts > test 146: a named file asks no reviewer, and its missing review is a warning': { fixed: 0, measured: { win32: 5_072 } },
  'tests/acceptance/plugin-notices.test.ts > S6-8: a byte-order mark before the runner line, and the hook and the tool read the same runner': { fixed: 0, measured: { win32: 5_071 } },
  'tests/acceptance/try.test.ts > test 127: JSON of a script rule': { fixed: 0, measured: { win32: 5_042 } },
  'tests/acceptance/cli.test.ts > test 42: not initialized, and no git': { fixed: 0, measured: { win32: 4_903 } },
  'tests/acceptance/rules.test.ts > R-87: the tool a user starts keeps its 30 seconds for a rule when the variable of the test entry is set': { fixed: 2_500, measured: { win32: 4_852 } },
  'tests/acceptance/cli.test.ts > test 43: usage': { fixed: 0, measured: { win32: 4_827 } },
  'tests/acceptance/uses.test.ts > test 84: a type may not use itself unless it names itself, and a subtype keeps its own list': { fixed: 0, measured: { win32: 4_776 } },
  'tests/acceptance/reviewer-law.test.ts > test 73: a crashed rule and an unreachable base stop the run before any call': { fixed: 0, measured: { win32: 4_762 } },
  'tests/acceptance/rules.test.ts > check-slice §3: what a rule prints goes to standard error': { fixed: 0, measured: { win32: 4_680 } },
  'tests/acceptance/prime.test.ts > test 101: prime in R and in U': { fixed: 0, measured: { win32: 4_662 } },
  'tests/acceptance/plugin.test.ts > R-88: the test entry of the hooks refuses a deadline as long as the shipped one, and no program a hook starts sees its variable': { fixed: 0, measured: { win32: 4_648 } },
  'tests/acceptance/waiver-key.test.ts > T6: the same file in a type that reads waivers gets waiver-unknown-rule (control)': { fixed: 0, measured: { win32: 4_625 } },
  'tests/acceptance/reviewer-law.test.ts > test 72: .lawcheck/verdicts and .lawcheck/.gitattributes have no type': { fixed: 0, measured: { win32: 4_623 } },
  'tests/acceptance/reviewer.test.ts > test 52: an advisory reviewer rule warns': { fixed: 0, measured: { win32: 4_586 } },
  'tests/acceptance/law.test.ts > test 15: a symlink and a binary file have no type; an unreadable file stops the run': { fixed: 0, measured: { win32: 4_544 } },
  "tests/acceptance/rules.test.ts > check-slice §3: a rule that writes to the runner's channel crashes as that rule": { fixed: 0, measured: { win32: 4_498 } },
  'tests/acceptance/cli.test.ts > test 41: JSON': { fixed: 0, measured: { win32: 4_432 } },
  'tests/acceptance/plugin-session.test.ts > test 157: prime with a broken law': { fixed: 0, measured: { win32: 4_426 } },
  'tests/acceptance/doctor.test.ts > test 131: doctor in S with a base, and its JSON': { fixed: 0, measured: { win32: 4_400 } },
  'tests/acceptance/rules.test.ts > test 22: one line per broken rule': { fixed: 0, measured: { win32: 4_361 } },
  'tests/acceptance/try.test.ts > test 118: a reviewer rule takes files alone': { fixed: 0, measured: { win32: 4_348 } },
  'tests/acceptance/self-law.test.ts > question 160: a committed break of each script rule and a forbidden use are found by the same check': { fixed: 0, measured: { win32: 4_301 } },
  'tests/acceptance/hostile.test.ts > S1-14: with the law below it, in pkg/, a marked file with no edit passes and an edited one is in the change': { fixed: 0, measured: { win32: 4_262 } },
  'tests/acceptance/plugin-turns.test.ts > test 175: a check that does not run is told once per session': { fixed: 0, measured: { win32: 4_241 } },
  'tests/acceptance/changes.test.ts > check-slice §4: a file staged and then put back is not in the change': { fixed: 0, measured: { win32: 4_188 } },
  'tests/acceptance/try.test.ts > commands-slice §5: a target that names a file git lists is that file, before it is a pattern': { fixed: 0, measured: { win32: 4_171 } },
  'tests/acceptance/hostile.test.ts > S1-14: with the law at the top of the work tree, a marked file with no edit passes and an edited one is in the change': { fixed: 0, measured: { win32: 4_138 } },
  'tests/acceptance/self-law.test.ts > question 160: the committed tree has no finding of an enforced rule and none of a built-in code, and only the waivers and the unresolved use listed here': { fixed: 0, measured: { win32: 4_135 } },
  'tests/acceptance/explain.test.ts > test 106: files with no type, and a new file of a type': { fixed: 0, measured: { win32: 4_051 } },
};
