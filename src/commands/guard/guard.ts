import { usage } from '../../core/report/errors.js';
import { guardJson, guardText } from '../../output/guard.js';
import type { Place, Row, Said } from '../../output/guard.js';
import { textFlag } from '../../steps/opening/args.js';
import type { Arguments } from '../../steps/opening/args.js';
import { ciState, hookState } from '../../steps/opening/guards.js';
import type { Repository } from '../../steps/opening/guards.js';
import type { Answer, CommandContext } from '../../steps/running/command.js';
import { stopped } from '../../steps/running/stopped.js';
import { guardCi, lawNeeded } from './ci.js';
import { guardHook } from './hooks.js';
import { repositoryAt } from './repository.js';
import { LAWS, SERVICES } from '../../core/settings/job-texts.js';
import type { Law, Service } from '../../core/settings/job-texts.js';

const PLACES: Place[] = ['commit', 'push', 'ci'];

function choice<T extends string>(args: Arguments, flag: string, allowed: readonly T[]): T | null | { problem: string } {
  const value = textFlag(args, flag);
  if (value === null) return null;
  const found = allowed.find((word) => word === value);
  return found ?? { problem: `the flag ${flag} takes ${allowed.join(', ').replace(/, (?=[^,]*$)/, ' or ')}, not '${value}'` };
}

interface Asked {
  place: Place | null;
  law: Law | null;
  on: Service | null;
}

function asked(args: Arguments): Asked | { problem: string } {
  const [word, extra] = args.words;
  const place = PLACES.find((known) => known === word) ?? null;
  if (word !== undefined && place === null) return { problem: `unknown argument '${word}'; guard takes commit, push or ci` };
  if (extra !== undefined) return { problem: `unexpected argument '${extra}'; guard takes one of commit, push or ci` };
  const law = choice(args, '--law', LAWS);
  const on = choice(args, '--on', SERVICES);
  if (typeof law === 'object' && law !== null) return law;
  if (typeof on === 'object' && on !== null) return on;
  if (place !== 'ci' && (law !== null || on !== null)) return { problem: 'the flags --law and --on go with lawcheck guard ci alone' };
  return { place, law, on };
}

function rowsOf({ tools }: CommandContext, repository: Repository): Row[] {
  const hooks = (['pre-commit', 'pre-push'] as const).map((hook, index): Row => {
    const state = hookState(tools, repository, hook);
    const place = index === 0 ? 'commit' : 'push';
    if (state.state === 'off') return { place, on: false, file: state.unsure?.file ?? null, idle: false, unsure: state.unsure?.line ?? null };
    return { place, on: state.state === 'on', file: state.file, idle: state.state === 'idle', unsure: null };
  });
  const ci = ciState(tools.disk, repository);
  const job: Row = ci.state === 'on'
    ? { place: 'ci', on: true, file: ci.file, idle: false, unsure: null }
    : { place: 'ci', on: false, file: ci.unsure?.file ?? null, idle: false, unsure: ci.unsure?.line ?? null };
  return [...hooks, job];
}

function said(context: CommandContext, { place, law, on }: Asked): Said {
  if (place === 'ci' && law === null) throw lawNeeded();
  const repository = repositoryAt(context);
  if (place === null) return { kind: 'rows', rows: rowsOf(context, repository) };
  if (place === 'ci') return guardCi(context, repository, law ?? 'both', on);
  return guardHook(context, repository, place === 'commit' ? 'pre-commit' : 'pre-push');
}

export async function guard(args: Arguments, context: CommandContext): Promise<Answer> {
  const read = asked(args);
  if ('problem' in read) return { errors: usage(read.problem).errors };
  return stopped(() => {
    const answer = said(context, read);
    return { code: 0, stdout: context.json ? guardJson(answer) : guardText(answer) };
  });
}
