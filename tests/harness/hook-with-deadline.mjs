import { DEADLINE } from '../../plugin/hooks/lib/deadline.mjs';

// startHook of tests/harness/start.ts passes the deadline of a test in this variable; it is removed before the hook runs, so neither the hook nor what it starts sees it.
const NAME = 'LAWCHECK_TEST_DEADLINE';

const given = Number(process.env[NAME]);
delete process.env[NAME];

// A refusal is one line on standard error, written before the process ends: an uncaught error would print the source line, which a Windows checkout ends with CR.
if (!(given > 0 && given < DEADLINE.seconds)) {
  process.stderr.write(`${NAME} gives ${given} seconds, and a test deadline is shorter than the shipped ${DEADLINE.seconds}\n`);
  process.exitCode = 1;
} else {
  DEADLINE.seconds = given;
  await import('../../plugin/hooks/lawcheck-hook.mjs');
}
