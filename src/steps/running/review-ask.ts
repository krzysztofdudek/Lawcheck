import { Unwritable } from '../../core/doors/disk.js';
import { VerdictsFull } from '../../core/doors/verdicts.js';
import type { Signer, VerdictWriting } from '../../core/doors/verdicts.js';
import { fileUnwritable, Stop } from '../../core/report/errors.js';
import { SIGNING_KEY } from '../../core/review/masking.js';
import { plural } from '../../core/text/numbers.js';
import type { RunTools } from '../opening/run-tools.js';
import { callAll, labelOf, preflight } from './review-calls.js';
import type { Calls, Group } from './review-calls.js';
import { providerOf } from './provider.js';
import { signerOf } from './review-signer.js';
import type { Ask, ReviewRun } from './portion/review-state.js';
import { present } from '../../core/text/present.js';

export interface ReviewsAsked {
  reviews: ReviewRun;
  asks: Ask[];
  groups: Group[];
  cap: number;
  env: RunTools['env'];
  // The command that makes these reviews, for the next steps.
  again: string;
  // What the files of the tree need of a verdicts file that is full.
  roomOf: () => Promise<string>;
  warn?: (line: string) => void;
}

// The reviewers the asks go to, in the order of the config, each with a provider of its own.
type Reviewers = Pick<ReviewRun, 'config' | 'named'>;

export function groupsOf(tools: Parameters<typeof providerOf>[0], { config, named }: Reviewers, asks: Ask[], env: RunTools['env']): Group[] {
  const all = named === null ? [config] : [...named.values()];
  return all.flatMap((one) => {
    const own = asks.filter((ask) => ask.config === one);
    return own.length === 0 ? [] : [{ config: one, provider: providerOf(tools, one, env), asks: own }];
  });
}

type Doors = Pick<RunTools, 'record' | 'hide' | 'verdicts' | 'machine'>;

export interface ReviewsMade extends Calls {
  passesRecorded: number;
}

function unwritable(path: string, message: string, next: string | null): Stop {
  return new Stop([fileUnwritable(path, { message }, next)]);
}

async function readyWriter(tools: Doors, { reviews, asks, roomOf }: ReviewsAsked, signer: Signer | null): Promise<VerdictWriting> {
  const writer = tools.verdicts.writer(reviews.root, tools.hide, signer);
  try {
    writer.ready(asks.map((ask) => ask.rule));
  } catch (error) {
    if (!(error instanceof VerdictsFull)) throw error;
    throw unwritable(error.path, `cannot be written (${error.cause}); ${await roomOf()}`, error.next);
  }
  return writer;
}

// Asks the reviewer for every review given and records the answers. All that can be known to stand in the way is found before the first call, since a call is paid for.
export async function askReviewer(tools: Doors, asked: ReviewsAsked): Promise<ReviewsMade> {
  const { reviews, asks, groups, cap, env, again, roomOf, warn } = asked;
  const { law, config } = reviews;
  const signing = signerOf(tools.verdicts, law.signers, env[SIGNING_KEY] ?? '', again);
  const blocked = preflight({ groups, config, cap, count: asks.length, again });
  if ('problem' in signing) throw new Stop([...blocked, signing.problem]);
  if (blocked.length > 0) throw new Stop(blocked);
  const writer = await readyWriter(tools, asked, signing.signer);
  for (const group of groups) warn?.(`lawcheck: ${plural(group.asks.length, 'reviewer call')} to ${labelOf(group.config)}`);
  const ready = groups.map((group) => ({ ...group, provider: present(group.provider) }));
  try {
    const calls = await callAll(tools, { groups: ready, writer, options: { cap } });
    return { ...calls, passesRecorded: writer.added };
  } catch (error) {
    if (!(error instanceof Unwritable)) throw error;
    const room = error instanceof VerdictsFull ? `; ${await roomOf()}` : '';
    const message = `cannot be written (${error.cause}), so the answers of the reviewer calls this run made are lost${room}`;
    throw unwritable(error.path, message, error.next);
  }
}
