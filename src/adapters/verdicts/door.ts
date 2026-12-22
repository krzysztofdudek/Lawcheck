import type { VerdictsDoor } from '../../core/doors/verdicts.js';
import { keptFailure } from './failures.js';
import { countPasses, readPasses } from './passes.js';
import { signingKey } from './signatures.js';
import { VerdictWriter } from './writer.js';

export function verdictsDoor(): VerdictsDoor {
  return {
    readPasses: (root, signers) => {
      const held = readPasses(root, signers);
      return {
        has: (pair) => held.has(pair),
        uncounted: (pair) => held.uncounted(pair),
        keptFailure: (key, rule, lineCount) => keptFailure(root, key, rule, lineCount),
      };
    },
    countPasses,
    signingKey,
    writer: (root, hide, signer) => new VerdictWriter(root, hide, signer),
  };
}
