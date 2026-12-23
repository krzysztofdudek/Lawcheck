import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defaultAnswer, filePath, openai } from './fake-reviewer.ts';
import { MiB, sparse, textHead } from '../limits/support.ts';
import { append, F, F_PATH, git, lawcheck, setRule, write } from './helpers.ts';
import { badConfig, badLaw, companionAlone, companionThrows, eachBeforeTheNext, inMain, linkOutside, noGit, noLaw, noRuleFile, overlap, tooLargeToType, withBrokenRunner, withSlowRule, withUnsupportedPath } from './two-faults.ts';
import type { Fault, Setting } from './two-faults.ts';
import { PAIR, refused } from './reviewer-law-shared.ts';
import { looked } from '../harness/time.ts';

const CHECK = 'lawcheck check';

const SECOND = 'src/core/added.ts';

const THIRD = 'src/core/void.ts';

const LIMIT = 'more than the 200,000 findings with 16,777,216 characters one run may hold';

const NARROW = 'next: run lawcheck check <path> on one file at a time and fix what it finds, then run lawcheck check';

// The messages of 4,096 findings of 4,096 characters are all a run may hold, so whatever a later step adds passes the limit at its own file.
const returning = (count: number) => `export function check({ files }) {\n  return files[0].path === '${F_PATH}' ? Array.from({ length: ${count} }, () => ({ message: 'm'.repeat(4096) })) : [];\n}\n`;

const fillTheRun = (r: string) => setRule(r, 'no-console', returning(4096));

// The steps of check in their order, each with a fault of its own.
const noBase: Fault = { name: 'a base that is no commit', args: ['--base', 'nope'], says: ['lawcheck: ERROR  1 error', "error[base-unreachable]  the base 'nope' names no commit here", 'next: pass --base with a branch or a commit that exists here'] };

const ruleThrows: Fault = {
  name: 'a rule that throws',
  plant: (r) => setRule(r, 'no-todo', "export function check() {\n  throw new Error('broken');\n}\n"),
  says: ['lawcheck: ERROR  1 error', `.lawcheck/rules/no-todo.mjs  error[rule-crashed]  throws on ${F_PATH}: broken`, 'next: fix .lawcheck/rules/no-todo.mjs, then run lawcheck check'],
};

const ruleReturnsTooMany: Fault = {
  name: 'a rule that returns too many findings',
  plant: (r) => setRule(r, 'no-console', returning(4097)),
  says: [
    'lawcheck: ERROR  1 error',
    '.lawcheck/rules/no-console.mjs  error[too-many-findings]  returns 4,097 findings with 16,781,312 characters of message in this run; the rules of a run may return 200,000 findings with 16,777,216 characters of message in all, and they returned 4,097 with 16,781,312',
    'next: make the rules return fewer findings, or ask the user to narrow the types that list them, then run lawcheck check',
  ],
};

// The uses of App.java need what every Java file declares, and no type takes the one that is too large to read.
const usesUnread: Fault = {
  name: 'a file the uses need and cannot read',
  law: (text) => `${text}  jvm:\n    paths: ["jvm/**"]\n    may_use: []\n`,
  plant: (r) => {
    write(r, 'jvm/App.java', 'class App { }\n');
    sparse(r, 'gen/Big.java', textHead('class Big { }\n'), 600_000_000);
  },
  says: ['lawcheck: ERROR  1 error', 'gen/Big.java  error[file-too-large]  the file holds 600,000,000 bytes, more than the 536,870,888 a file read as text may hold', 'next: make gen/Big.java hold at most 536,870,888 bytes, or ask the user to leave it out of the types with a pattern that starts with ! in .lawcheck/law.yaml, then run lawcheck check'],
};

const untypedPastTheLimit: Fault = {
  name: 'an untyped file past the limit of findings',
  law: (text) => text.replace('rules:\n', 'required: ["src/**"]\n\nrules:\n'),
  plant: (r) => {
    fillTheRun(r);
    write(r, 'src/zone.txt', 'zone\n');
  },
  says: ['lawcheck: ERROR  1 error', `src/zone.txt  error[too-many-findings]  brings the findings of this run to 4,097 with 16,777,285 characters of message, ${LIMIT}`, NARROW],
};

const waiverPastTheLimit: Fault = {
  name: 'a waiver past the limit of findings',
  plant: (r) => {
    fillTheRun(r);
    write(r, F_PATH, F);
  },
  says: ['lawcheck: ERROR  1 error', `${F_PATH}  error[too-many-findings]  brings the findings of this run to 4,097 with 16,777,260 characters of message, ${LIMIT}`, NARROW],
};

const verdictsUnread: Fault = {
  name: 'verdicts that cannot be read',
  plant: (r) => void mkdirSync(join(r, '.lawcheck/verdicts')),
  says: ['lawcheck: ERROR  1 error', '.lawcheck/verdicts  error[file-unreadable]  the file cannot be read (EISDIR)', 'next: make .lawcheck/verdicts readable, then run lawcheck check'],
};

const keptAnswerPastTheLimit: Fault = {
  name: 'a kept answer past the limit of findings',
  plant: async (r, env) => {
    setRule(r, 'no-console', returning(0));
    const asked = await lawcheck(r, ['check', '--review', '--base', 'main'], env);
    assert.equal(asked.code, 1, asked.stdout);
    fillTheRun(r);
    write(r, SECOND, 'export const second = 1;\n');
  },
  says: ['lawcheck: ERROR  1 error', `${F_PATH}  error[too-many-findings]  brings the findings of this run to 4,098 with 16,777,332 characters of message, ${LIMIT}`, NARROW],
};

const noCallsAllowed: Fault = {
  name: 'more calls than the run may send',
  args: ['--max-calls', '0'],
  says: ['lawcheck: ERROR  1 error', 'error[too-many-reviews]  this run needs 1 reviewer calls and may send 0', "next: 1 reviewer calls are needed and the limit is 0; raising reviewer.max_calls or --max-calls is the user's decision"],
};

const nowhereToWrite: Fault = {
  name: 'a place for answers that is a file',
  plant: (r) => write(r, '.lawcheck/.local', ''),
  says: ['lawcheck: ERROR  1 error', '.lawcheck/.local  error[file-unwritable]  cannot be written (EEXIST)', 'next: make .lawcheck/.local writable, then run lawcheck check again'],
};

const answerLost: Fault = {
  name: 'an answer that cannot be written',
  plant: (r) => write(r, SECOND, 'export const second = 1;\n'),
  // The place for answers is taken away once the two other files have their answers, so the run has met a failed call by then.
  answer: async (request, fake, r) => {
    if (filePath(request.prompt) !== SECOND) return null;
    const kept = join(r, '.lawcheck/.local/failures');
    const failed = await looked(() => fake.requests.length >= 3 && !fake.requests.some((other) => other !== request && other.end === 0) && existsSync(kept) && readdirSync(kept).length > 0, 15_000);
    assert.ok(failed, 'the calls before the last one did not all end, or no answer of theirs was kept');
    rmSync(join(r, '.lawcheck/.local'), { recursive: true });
    writeFileSync(join(r, '.lawcheck/.local'), '');
    return openai(defaultAnswer(request.prompt));
  },
  says: ['lawcheck: ERROR  1 error', '.lawcheck/.local  error[file-unwritable]  cannot be written (EEXIST), so the answers of the reviewer calls this run made are lost', 'next: make .lawcheck/.local writable, then run lawcheck check again'],
  calls: 3,
};

const callFails: Fault = {
  name: 'a call that fails',
  plant: (r) => write(r, THIRD, 'export const third = 1;\n'),
  answer: (request) => (filePath(request.prompt) === THIRD ? refused() : null),
  says: [
    'lawcheck: ERROR  1 error, 2 reviewer calls',
    `${THIRD}  error[reviewer-unreachable]  clear-errors: HTTP 400 Bad Request`,
    'next: the reply above is the provider\'s own; when it does not say what to change, ask the user, then run the same command again; what was answered is kept, so it asks only the rest',
  ],
  calls: 2,
};

const answerPastTheLimit: Fault = {
  name: 'an answer past the limit of findings',
  plant: fillTheRun,
  says: ['lawcheck: ERROR  1 error, 1 reviewer call', `${F_PATH}  error[too-many-findings]  brings the findings of this run to 4,098 with 16,777,332 characters of message, ${LIMIT}`, NARROW],
  calls: 1,
};

const reviewing = (args: string[]) => ['check', '--review', ...(args.includes('--base') ? [] : ['--base', 'main']), ...args];

test('test 1517: of two faults of neighbouring steps check reports the earlier one, with its text and with no call, from finding the law to reading the uses', async () => {
  const target: Fault = { name: 'a target outside the root', args: ['../x'], says: ['lawcheck: ERROR  1 error', "error[usage]  the path '../x' lies outside the root of the law", 'next: run lawcheck check as its usage line says: lawcheck check --help'] };
  await eachBeforeTheNext([noLaw(CHECK), noGit(CHECK), badLaw(CHECK), badConfig(CHECK), noRuleFile(CHECK), target, tooLargeToType(CHECK), overlap(CHECK)], (args) => ['check', ...args]);
  await eachBeforeTheNext([overlap(CHECK), noBase, linkOutside(CHECK), ruleThrows, ruleReturnsTooMany, companionThrows(CHECK), usesUnread], reviewing);
});

test('test 1517: of two faults of neighbouring steps check reports the earlier one, with its text and the calls it made, from reading the uses to the answers', async () => {
  await eachBeforeTheNext([usesUnread, untypedPastTheLimit, waiverPastTheLimit, verdictsUnread, keptAnswerPastTheLimit, noCallsAllowed, nowhereToWrite, answerLost, callFails, answerPastTheLimit], reviewing);
});

test('test 1517: without --review an answer kept past the limit of findings is named before a file with no verdict, though that file comes first', async () => {
  const unreviewed: Fault = {
    name: 'a file with no verdict past the limit of findings',
    plant: fillTheRun,
    says: ['lawcheck: ERROR  1 error', `${F_PATH}  error[too-many-findings]  brings the findings of this run to 4,097 with 16,777,260 characters of message, ${LIMIT}`, NARROW],
  };
  assert.ok(SECOND < F_PATH);
  await eachBeforeTheNext([keptAnswerPastTheLimit, unreviewed], () => ['check', '--base', 'main']);
});

test('test 1517: of two faults of neighbouring steps check by the law of another commit reports the earlier one, from finding the commit to the base of the change', async () => {
  const noCommit: Fault = { name: 'a law of no commit', args: ['--law-from', 'nope'], says: ['lawcheck: ERROR  1 error', "error[law-from-unreachable]  the ref 'nope' that --law-from names is no commit here", 'next: pass --law-from with a commit here that holds .lawcheck/law.yaml, such as the base of the change'] };
  const packages: Fault = {
    name: 'a package in the law folder',
    plant: (r) => {
      write(r, '.lawcheck/node_modules/p/index.js', 'export const p = 1;\n');
      git(r, 'add', '-f', '.lawcheck/node_modules');
    },
    says: [
      'lawcheck: ERROR  1 error',
      ".lawcheck/node_modules/p/index.js  error[law-from-packages]  git lists this file in .lawcheck/node_modules, and a package that a rule of 'main' imports cannot come from the change",
      'next: take .lawcheck/node_modules out of git, such as with git rm -r --cached .lawcheck/node_modules, and name it in .gitignore',
    ],
  };
  const brought: Fault = {
    name: 'a config of one machine that the change brings',
    plant: (r) => {
      write(r, '.lawcheck/Config.Local.yaml', 'reviewer:\n  max_calls: 3\n');
      git(r, 'add', '-f', '.lawcheck/Config.Local.yaml');
    },
    says: ['lawcheck: ERROR  1 error', '.lawcheck/Config.Local.yaml  error[config-invalid]  git tracks this file, which a file system that ignores case reads as .lawcheck/config.local.yaml, and the settings of one machine cannot come from the change', 'next: ask the user to take .lawcheck/Config.Local.yaml out of git, such as with git rm --cached .lawcheck/Config.Local.yaml, then run lawcheck check'],
  };
  // git ignores the file, as it ignores the folder that stands there, so it is no package of the change.
  const noCopy: Fault = {
    name: 'a place for the copy of the rules that is a file',
    plant: (r) => {
      append(r, '.git/info/exclude', '.lawcheck/.local\n');
      write(r, '.lawcheck/.local', '');
    },
    says: ['lawcheck: ERROR  1 error', '.lawcheck/.local  error[file-unwritable]  cannot be written (it is no folder)', 'next: make .lawcheck/.local writable, then run lawcheck check again'],
  };
  const byMain = (args: string[]) => reviewing([...args, ...(args.includes('--law-from') ? [] : ['--law-from', 'main'])]);
  const lawOfMain = inMain(badLaw(CHECK), ['lawcheck: ERROR  1 error', ".lawcheck/law.yaml:2  error[law-invalid]  unknown key 'rulez' at the top of the law (did you mean 'rules'?), in the law of 'main' that --law-from names", 'next: fix .lawcheck/law.yaml, then run lawcheck check']);
  const configOfMain = inMain(badConfig(CHECK), ['lawcheck: ERROR  1 error', ".lawcheck/config.yaml:1  error[config-invalid]  unknown key 'reviewr' at the top of the config (did you mean 'reviewer'?), in the law of 'main' that --law-from names", 'next: ask the user to fix .lawcheck/config.yaml, then run lawcheck check']);
  const ruleOfMain = inMain(noRuleFile(CHECK), ['lawcheck: ERROR  1 error', ".lawcheck/law.yaml:6  error[rule-missing-file]  the rule 'no-todo' has neither .lawcheck/rules/no-todo.mjs nor .lawcheck/rules/no-todo.md, in the law of 'main' that --law-from names", 'next: ask the user to write the rule files the law names or to take their rules out of the law, then run lawcheck check']);
  const overlapOfMain = inMain(overlap(CHECK), overlap(CHECK).says);
  await eachBeforeTheNext([noGit(CHECK), noCommit, brought, packages, ruleOfMain, tooLargeToType(CHECK), overlapOfMain, noCopy, noBase], byMain);
  await eachBeforeTheNext([lawOfMain, configOfMain, brought], byMain);
  // The law of main has no script rule, so the copy of its rules is made for the companion.
  const aloneOnMain: Setting = { law: companionAlone.law, main: companionAlone.plant as (r: string) => void };
  await eachBeforeTheNext([overlapOfMain, noCopy, noBase, linkOutside(CHECK)], byMain, aloneOnMain);
});

test('test 1517: check reports a root the runner cannot guard and a runner that does not start each after the fault of the step before and before the fault of the next, for script rules and for a companion alone', async () => {
  const move = "next: move the repository, or Lawcheck itself, to a path with no * or backslash, then run lawcheck check; Lawcheck grants a rule read access to its own folder for the readers it ships, so that path must be as plain as the root";
  await Promise.all([
    ...[{}, companionAlone].flatMap((setting) => [
      withUnsupportedPath(move, (unsupported) => eachBeforeTheNext([noBase, unsupported, linkOutside(CHECK)], reviewing, setting)),
      withBrokenRunner(CHECK, (broken) => eachBeforeTheNext([linkOutside(CHECK), broken, usesUnread], reviewing, setting)),
    ]),
  ]);
});

test('test 1517: check reports a rule past the time of the rules after a link that leads outside and before a rule that returns too many findings', async () => {
  const spins = "export function check() {\n  while (true) {}\n}\n";
  await withSlowRule(CHECK, { module: '.lawcheck/rules/no-todo.mjs', source: spins, spinsOn: F_PATH }, (slow) => eachBeforeTheNext([linkOutside(CHECK), slow, ruleReturnsTooMany], reviewing));
});

test('test 1517: where only a companion needs the runner, check reports the fault of the earlier step, from the types to reading the uses', async () => {
  const spins = "export function companion() {\n  while (true) {}\n}\n";
  await Promise.all([
    eachBeforeTheNext([overlap(CHECK), noBase, linkOutside(CHECK), companionThrows(CHECK), usesUnread], reviewing, companionAlone),
    withSlowRule(CHECK, { module: PAIR, source: spins, spinsOn: F_PATH }, (slow) => eachBeforeTheNext([linkOutside(CHECK), slow, usesUnread], reviewing, companionAlone)),
  ]);
});

test('test 1517: a full verdicts file is told only after the companions its count needs have run, and a missing signing key is told with the calls past their limit', async () => {
  // The change holds no file this companion throws on, so only the count of what every file of the law needs meets it.
  const companionThrowsElsewhere: Fault = {
    ...companionThrows(CHECK),
    name: 'a companion that throws on a file outside the change',
    plant: (r) => write(r, PAIR, "export function companion({ file }) {\n  if (file.path === 'src/core/tax.ts') throw new Error('no pair');\n  return [];\n}\n"),
    says: ['lawcheck: ERROR  1 error', `${PAIR}  error[rule-crashed]  throws on src/core/tax.ts: no pair`, `next: fix ${PAIR}, then run lawcheck check`],
  };
  const room = 'of its 0 passes the files of this tree need 0, and a review of every file of this law would take 3 reviewer calls';
  const ask = 'next: ask the user how to make room in .lawcheck/verdicts: its passes are hashes, so none can be told apart by hand';
  const tooLargeToRead: Fault = {
    name: 'verdicts too large to read',
    plant: (r) => sparse(r, '.lawcheck/verdicts', textHead('none\n'), 16 * MiB + 1),
    says: ['lawcheck: ERROR  1 error', `.lawcheck/verdicts  error[file-unreadable]  the file cannot be read (it holds more than 16 MiB); ${room}`, ask],
  };
  const noRoomToWrite: Fault = {
    name: 'verdicts with no room for a pass',
    plant: (r) => write(r, '.lawcheck/verdicts', `${'x'.repeat(63)}\n`.repeat(MiB / 4)),
    says: ['lawcheck: ERROR  1 error', `.lawcheck/verdicts  error[file-unwritable]  cannot be written (with the passes of this run it would hold more than 16 MiB, the most a run reads of it); ${room}`, ask],
  };
  await eachBeforeTheNext([companionThrowsElsewhere, tooLargeToRead], reviewing);
  await eachBeforeTheNext([companionThrowsElsewhere, noRoomToWrite, nowhereToWrite], reviewing);
  // The file fills up while the reviewer answers, so the pass of this run is the one that finds no room.
  const noRoomAtTheWrite: Fault = {
    name: 'verdicts that fill up during the run',
    answer: (_request, _fake, r) => {
      write(r, '.lawcheck/verdicts', Array.from({ length: 364_722 }, (_, i) => `${i.toString(16).padStart(32, '0')} clear-errors\n`).join(''));
      return openai('{"verdict":"pass","findings":[]}');
    },
    says: [
      'lawcheck: ERROR  1 error',
      `.lawcheck/verdicts  error[file-unwritable]  cannot be written (with the passes of this run it would hold more than 16 MiB, the most a run reads of it), so the answers of the reviewer calls this run made are lost; ${room.replace('of its 0 passes', 'of its 364,722 passes')}`,
      ask,
    ],
    calls: 1,
  };
  await eachBeforeTheNext([{ ...companionThrowsElsewhere, calls: 1 }, noRoomAtTheWrite], reviewing);
  // No rule judges the changed file, so the runner is guarded for the first time when the passes of a full file are counted.
  const countedForTax: Setting = {
    law: (text) => companionAlone.law!(text).replace('        rules: [clear-errors]\n', '        types:\n          tax:\n            paths: ["src/core/tax.ts"]\n            rules: [clear-errors]\n'),
    plant: async (r, env) => {
      await companionAlone.plant!(r, env);
      await tooLargeToRead.plant!(r, env);
    },
  };
  const tooLargeForOne: Fault = { ...tooLargeToRead, says: tooLargeToRead.says.map((line) => (line as string).replace('3 reviewer calls', '1 reviewer call')) };
  await eachBeforeTheNext([linkOutside(CHECK), companionThrowsElsewhere, tooLargeForOne], reviewing, countedForTax);
  const both: Fault = {
    ...noCallsAllowed,
    name: 'no signing key and more calls than the run may send',
    law: (text) => `${text}\nsigners:\n  alice: 11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo\n`,
    says: [
      'lawcheck: ERROR  2 errors',
      'error[not-a-signer]  the law names signers and LAWCHECK_SIGNING_KEY is not set, so this run could record no pass that counts',
      'error[too-many-reviews]  this run needs 1 reviewer calls and may send 0',
      'next: ask the user to set LAWCHECK_SIGNING_KEY to the signing key of a signer that .lawcheck/law.yaml names, then run lawcheck check --review --base main',
    ],
  };
  await eachBeforeTheNext([both, nowhereToWrite], reviewing);
});
