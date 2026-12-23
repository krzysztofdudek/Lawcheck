import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { withFake } from './fake-reviewer.ts';
import { sparse, textHead } from '../limits/support.ts';
import { badConfig, badLaw, companionThrows, eachBeforeTheNext, linkOutside, noGit, noLaw, noRuleFile, overlap, PAIR, tooLargeToType, withBrokenRunner, withCompanion, withSlowRule, withUnsupportedPath } from './two-faults.ts';
import type { Fault } from './two-faults.ts';
import { F, F_PATH, REVIEWER_CONFIG, setRule, withR, write } from './helpers.ts';
import { tryIn } from './try-bench.ts';

const TOO_MANY = `export function check({ files }) {\n  return files[0].path === '${F_PATH}' ? Array.from({ length: 4097 }, () => ({ message: 'm'.repeat(4096) })) : [];\n}\n`;

const AGAIN = 'lawcheck try again';

const USAGE = 'next: run lawcheck try as its usage line says: lawcheck try --help';

const usage = (name: string, args: string[], message: string): Fault => ({ name, args, says: ['lawcheck: ERROR  1 error', `error[usage]  ${message}`, USAGE] });

const noTarget = usage('a target that is no file', ['nope.ts'], "the target 'nope.ts' selects no file: git ignores it or it does not exist");

// A fault that leaves a word out says so with a mark that no command line gets.
const NO_RULE = '<no rule>';

const NO_FILE = '<no file>';

const tryingScript = (args: string[]) => ['try', ...(args.includes(NO_RULE) || args.includes('nope') ? [] : ['no-console']), ...args.filter((arg) => arg !== NO_RULE)];

const tryingReviewer = (args: string[]) => ['try', 'clear-errors', ...(args.includes(NO_FILE) || args.some((arg) => arg.endsWith('.ts')) ? [] : [F_PATH]), ...args.filter((arg) => arg !== NO_FILE)];

const contextUnread: Fault = {
  name: 'a context file too large to read',
  plant: (r) => sparse(r, 'docs/errors.md', textHead('# Errors\n'), 600_000_000),
  says: ['lawcheck: ERROR  1 error', 'docs/errors.md  error[file-too-large]  the file holds 600,000,000 bytes, more than the 536,870,888 a file read as text may hold', 'next: make docs/errors.md hold at most 536,870,888 bytes, or ask the user to leave it out of the types with a pattern that starts with ! in .lawcheck/law.yaml, then run lawcheck try again'],
};

const tooLarge: Fault = {
  name: 'a prompt past its limit',
  plant: (r) => write(r, '.lawcheck/config.yaml', `${REVIEWER_CONFIG}  max_chars: 100\n`),
  says: ['lawcheck: ERROR  1 error', `${F_PATH}  error[too-large-to-review]  the prompt for clear-errors holds 2046 characters; reviewer.max_chars is 100`, "next: try clear-errors on a smaller file, or ask the user to raise reviewer.max_chars in .lawcheck/config.yaml"],
};

const tooMany: Fault = {
  name: 'a rule that returns too many findings',
  plant: (r) => setRule(r, 'no-console', TOO_MANY),
  says: [
    'lawcheck: ERROR  1 error',
    '.lawcheck/rules/no-console.mjs  error[too-many-findings]  returns 4,097 findings with 16,781,312 characters of message in this run; the rules of a run may return 200,000 findings with 16,777,216 characters of message in all, and they returned 4,097 with 16,781,312',
    'next: make the rules return fewer findings, or ask the user to narrow the types that list them, then run lawcheck try again',
  ],
};

const MOVE = 'next: move the repository, or Lawcheck itself, to a path with no * or backslash, then run lawcheck try again; Lawcheck grants a rule read access to its own folder for the readers it ships, so that path must be as plain as the root';

const noTimes = usage('--times 0', ['--times', '0'], 'the flag --times takes a number of at least 1');

test('test 1518: of two faults of neighbouring steps try of a script rule reports the earlier one, with its text', async () => {
  const unbound: Fault = {
    ...usage('a rule no type lists', [], 'no file has a type that lists no-console; name the files to try it on: lawcheck try no-console <path or pattern>'),
    law: (text) => text.replace('        rules: [no-console, clear-errors]\n', ''),
  };
  // The rule returns more than a run may hold for its first file and throws on its last.
  const throws: Fault = {
    name: 'a rule that throws',
    plant: (r) => setRule(r, 'no-console', TOO_MANY.replace('  return ', "  if (files[0].path === 'src/core/tax.ts') throw new Error('broken');\n  return ")),
    says: ['lawcheck: ERROR  1 error', '.lawcheck/rules/no-console.mjs  error[rule-crashed]  throws on src/core/tax.ts: broken', 'next: fix .lawcheck/rules/no-console.mjs, then run lawcheck try again'],
  };
  const unknown: Fault = usage('a rule the law does not have', ['nope'], "the law has no rule 'nope'");
  // The flags also go with no reviewer rule together, which the next step would say.
  const flags = usage('flags of reviewer rules', ['--dry-run', '--max-calls', '3'], '--times, --dry-run and --max-calls go only with a reviewer rule, and no-console is a script rule');
  const noRule = usage('no rule', [NO_RULE], 'try takes the id of a rule: lawcheck try <rule> [<path or pattern>...]');
  await eachBeforeTheNext([noRule, noTimes, noLaw(AGAIN), noGit(AGAIN), badLaw(AGAIN), unknown, badConfig(AGAIN), noRuleFile(AGAIN), contextUnread, flags, noTarget, tooLargeToType(AGAIN), overlap(AGAIN), unbound, linkOutside(AGAIN), throws, tooMany], tryingScript);
  await Promise.all([
    withUnsupportedPath(MOVE, (unsupported) => eachBeforeTheNext([unbound, unsupported, linkOutside(AGAIN)], tryingScript)),
    withBrokenRunner(AGAIN, (broken) => eachBeforeTheNext([linkOutside(AGAIN), broken], tryingScript)),
  ]);
});

test('test 1518: try reports a rule past the time of the rules after a link that leads outside, and before the too many findings it returned', async () => {
  const spins = TOO_MANY.replace('  return ', "  if (files[0].path === 'src/core/tax.ts') while (true) {}\n  return ");
  await withSlowRule(AGAIN, { module: '.lawcheck/rules/no-console.mjs', source: spins, spinsOn: 'src/core/tax.ts' }, (slow) => eachBeforeTheNext([linkOutside(AGAIN), slow, tooMany], tryingScript));
});

test('test 1518: of two faults of neighbouring steps try of a reviewer rule reports the earlier one, with its text and the calls it made', async () => {
  const flags = usage('--max-calls with --dry-run', ['--dry-run', '--max-calls', '3'], '--max-calls does not go with --dry-run, which makes no call');
  const pattern = usage('a pattern', ['src/core/*.ts'], "a reviewer rule takes files one by one, and 'src/core/*.ts' is a pattern");
  const noCallsAllowed: Fault = {
    name: 'more calls than the run may send',
    args: ['--max-calls', '0'],
    says: ['lawcheck: ERROR  1 error', 'error[too-many-reviews]  this run needs 1 reviewer calls and may send 0', "next: 1 reviewer calls are needed and the limit is 0; raising reviewer.max_calls or --max-calls is the user's decision"],
  };
  const callFails: Fault = {
    name: 'a call that fails',
    answer: () => ({ status: 400, body: '{}' }),
    says: [
      'lawcheck: ERROR  1 error, 1 reviewer call',
      `${F_PATH}  error[reviewer-unreachable]  clear-errors: HTTP 400 Bad Request`,
      'next: the reply above is the provider\'s own; when it does not say what to change, ask the user, then run the same command again; try keeps no answer, so it makes every call again',
    ],
    calls: 1,
  };
  const noFile = usage('a reviewer rule with no file', [NO_FILE], 'a reviewer rule is tried on the files you name, one call each: lawcheck try clear-errors <file>...');
  await eachBeforeTheNext([noRuleFile(AGAIN), contextUnread, flags, pattern, noTarget, tooLargeToType(AGAIN), overlap(AGAIN), tooLarge, noCallsAllowed, callFails], tryingReviewer);
  await eachBeforeTheNext([flags, noFile, overlap(AGAIN)], tryingReviewer);
});

test('test 1518: try of a reviewer rule with a companion reports the fault of the earlier step, from the types to the size of the prompt', async () => {
  const spins = 'export function companion() {\n  while (true) {}\n}\n';
  await Promise.all([
    eachBeforeTheNext([tooLargeToType(AGAIN), overlap(AGAIN), linkOutside(AGAIN), companionThrows(AGAIN), tooLarge], tryingReviewer, withCompanion),
    withUnsupportedPath(MOVE, (unsupported) => eachBeforeTheNext([overlap(AGAIN), unsupported, linkOutside(AGAIN)], tryingReviewer, withCompanion)),
    withBrokenRunner(AGAIN, (broken) => eachBeforeTheNext([linkOutside(AGAIN), broken, tooLarge], tryingReviewer, withCompanion)),
    withSlowRule(AGAIN, { module: PAIR, source: spins, spinsOn: F_PATH }, (slow) => eachBeforeTheNext([linkOutside(AGAIN), slow, tooLarge], tryingReviewer, withCompanion)),
  ]);
});

test('test 1518: try tells a missing reviewer together with the calls past their limit, and a dry run ends before a prompt past its limit stops a try', async () => {
  const noReviewer: Fault = {
    name: 'no reviewer and more calls than the run may send',
    plant: (r) => rmSync(join(r, '.lawcheck/config.yaml')),
    args: ['--max-calls', '0'],
    says: [
      'lawcheck: ERROR  2 errors',
      'error[reviewer-not-configured]  no reviewer.provider is set in .lawcheck/config.yaml',
      'error[too-many-reviews]  this run needs 1 reviewer calls and may send 0',
      'next: ask the user to set reviewer.provider and reviewer.model in .lawcheck/config.yaml, then run lawcheck try again',
    ],
  };
  await eachBeforeTheNext([noReviewer], (args) => ['try', 'clear-errors', F_PATH, ...args]);
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F);
      write(r, '.lawcheck/config.yaml', `${REVIEWER_CONFIG}  max_chars: 100\n`);
      const dry = await tryIn(r, ['clear-errors', F_PATH, '--dry-run'], { LAWCHECK_REVIEWER_ENDPOINT: fake.url });
      assert.equal(dry.stdout, `lawcheck: try clear-errors (reviewer rule, enforced)  dry run: 0 reviewer calls, none made\n\n${F_PATH}  too large: a prompt of 2127 characters; reviewer.max_chars is 100\n`);
      assert.equal(dry.code, 0);
      assert.equal(fake.requests.length, 0);
    });
  });
});
