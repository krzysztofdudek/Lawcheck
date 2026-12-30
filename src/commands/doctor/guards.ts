import { walk } from '../../core/law/law.js';
import { thenRun } from '../../core/report/next-steps.js';
import { present } from '../../core/text/present.js';
import { blockedSaid, ciState, hookState, repositoryOf } from '../../steps/opening/guards.js';
import type { CiState, HookState } from '../../steps/opening/guards.js';
import { note, ok, stepTo } from './rows.js';
import type { Found, Inputs, Row } from './rows.js';

const WHEN = { 'pre-commit': 'before each commit', 'pre-push': 'before each push' } as const;

function nothingSaid(states: (HookState | CiState)[]): string {
  const unsure = states.flatMap((state) => (state.state === 'off' && state.unsure !== null ? [state.unsure] : []))[0];
  if (unsure === undefined) return 'nothing runs lawcheck check by itself, so a breach shows only when somebody runs it';
  return `Lawcheck sees a line in ${unsure.file} and cannot tell whether it runs the check, so look at it: ${unsure.line}`;
}

// A repository may be guarded by something Lawcheck cannot see, such as a job kept elsewhere, so nothing here fails.
export function guardRow({ tools, cwd }: Inputs, found: Found): Row {
  let types = 0;
  walk(present(found.law).types, () => types++);
  if (types === 0) return { state: 'skip', message: 'the law has no types yet', next: null };
  const repository = repositoryOf(tools, present(found.root), cwd);
  const hooks = (['pre-commit', 'pre-push'] as const).map((hook) => ({ hook, state: hookState(tools, repository, hook) }));
  const ci = ciState(tools.disk, repository);
  const idle = hooks.map(({ state }) => state).find((state): state is Extract<HookState, { state: 'idle' }> => state.state === 'idle');
  if (idle !== undefined) return note(`${idle.file} runs lawcheck check, and git in this clone does not run it`, stepTo(thenRun('ask the user', idle.fix), idle.fix));
  const runs = [
    ...hooks.flatMap(({ hook, state }) => (state.state === 'on' ? [`${WHEN[hook]} (${state.file})`] : [])),
    ...(ci.state === 'on' ? [`in CI (${ci.file})`] : []),
  ];
  const blocked = hooks.flatMap(({ state }) => (state.state === 'off' && state.spot.kind === 'blocked' ? [state.spot] : []))[0];
  if (runs.length === 0 && blocked !== undefined) {
    const step = 'ask the user to set core.hooksPath to a folder git can read here, or to unset it';
    return note(`${blockedSaid(blocked)}, and nothing runs lawcheck check by itself`, stepTo(thenRun(step, 'lawcheck doctor'), 'lawcheck doctor'));
  }
  if (runs.length === 0) return note(nothingSaid([...hooks.map(({ state }) => state), ci]), stepTo(thenRun('ask the user', 'lawcheck guard'), 'lawcheck guard'));
  return ok(`lawcheck check runs ${runs.join(' and ')}`);
}
