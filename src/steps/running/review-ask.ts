import { Unwritable } from '../../adapters/disk/unwritable.js';
import { VerdictsFull } from '../../adapters/verdicts/errors.js';
import { VerdictWriter } from '../../adapters/verdicts/writer.js';
import type { Signer } from '../../adapters/verdicts/signatures.js';
import { Stop } from '../../core/report/errors.js';
import { SIGNING_KEY } from '../../core/review/masking.js';
import type { Provider } from '../../core/review/provider.js';
import { plural } from '../../core/text/numbers.js';
import type { RunTools } from '../opening/run-tools.js';
import { callAll, preflight } from './review-calls.js';
import type { Calls } from './review-calls.js';
import { signerOf } from './review-signer.js';
import type { Ask, ReviewRun } from './review-state.js';

export interface ReviewsAsked {
  reviews: ReviewRun;
  asks: Ask[];
  provider: Provider | null;
  cap: number;
  env: RunTools['env'];
  // The command that makes these reviews, for the next steps.
  again: string;
  // What the files of the tree need of a verdicts file that is full.
  roomOf: () => Promise<string>;
  warn?: (line: string) => void;
}

export interface ReviewsMade extends Calls {
  passesRecorded: number;
}

function unwritable(path: string, message: string, next: string | null): Stop {
  return new Stop([{ code: 'file-unwritable', file: path, line: null, message, ...(next === null ? {} : { next }) }]);
}

async function readyWriter(hide: RunTools['hide'], { reviews, asks, roomOf }: ReviewsAsked, signer: Signer | null): Promise<VerdictWriter> {
  const writer = new VerdictWriter(reviews.root, hide, signer);
  try {
    writer.ready(asks.map((ask) => ask.rule));
  } catch (error) {
    if (!(error instanceof VerdictsFull)) throw error;
    throw unwritable(error.path, `cannot be written (${error.cause}); ${await roomOf()}`, error.next);
  }
  return writer;
}

// Asks the reviewer for every review given and records the answers. All that can be known to stand in the way is found before the first call, since a call is paid for.
export async function askReviewer(tools: Pick<RunTools, 'record' | 'hide'>, asked: ReviewsAsked): Promise<ReviewsMade> {
  const { reviews, asks, provider, cap, env, again, roomOf, warn } = asked;
  const { law, config } = reviews;
  const signing = signerOf(law.signers, env[SIGNING_KEY] ?? '', again);
  const blocked = preflight({ provider, config, cap, count: asks.length, again });
  if ('problem' in signing) throw new Stop([...blocked, signing.problem]);
  if (blocked.length > 0) throw new Stop(blocked);
  const writer = await readyWriter(tools.hide, asked, signing.signer);
  warn?.(`lawcheck: ${plural(asks.length, 'reviewer call')} to ${config.provider}`);
  const options = { cap, parallel: config.parallel, timeoutSeconds: config.timeout };
  try {
    const calls = await callAll(tools, { asks, provider: provider!, writer, options });
    return { ...calls, passesRecorded: writer.added };
  } catch (error) {
    if (!(error instanceof Unwritable)) throw error;
    const room = error instanceof VerdictsFull ? `; ${await roomOf()}` : '';
    const message = `cannot be written (${error.cause}), so the answers of the reviewer calls this run made are lost${room}`;
    throw unwritable(error.path, message, error.next);
  }
}
