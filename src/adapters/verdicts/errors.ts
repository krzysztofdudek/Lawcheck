import { readFailure } from '../../core/report/errors.js';
import { FILE_TEXT_BYTES } from '../../core/report/limits.js';
import { VERDICTS } from '../../core/report/paths.js';
import { mib } from '../../core/text/numbers.js';

export class VerdictsUnreadable extends Error {
  constructor(readonly cause: string) {
    super(`${VERDICTS} cannot be read (${cause})`);
  }
}

export class Unwritable extends Error {
  constructor(
    readonly path: string,
    readonly cause: string,
    readonly next: string | null = null,
  ) {
    super(`${path} cannot be written (${cause})`);
  }
}

// A pass is a hash of what it judged, so no step removes only the passes this tree does not need, and passes another branch needs come back through the union merge.
export const FULL_NEXT = `ask the user how to make room in ${VERDICTS}: its passes are hashes, so none can be told apart by hand`;

export class VerdictsFull extends Unwritable {
  constructor() {
    super(VERDICTS, `with the passes of this run it would hold more than ${mib(FILE_TEXT_BYTES)}, the most a run reads of it`, FULL_NEXT);
  }
}

export function writing<T>(path: string, work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (error instanceof Unwritable) throw error;
    throw new Unwritable(path, readFailure(error));
  }
}
