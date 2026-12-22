import { signingKey } from '../../adapters/verdicts/signatures.js';
import type { Signer } from '../../adapters/verdicts/signatures.js';
import { errorItem } from '../../core/report/errors.js';
import { thenRun } from '../../core/report/next-steps.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import { SIGNING_KEY } from '../../core/review/masking.js';

const SET_IT = `ask the user to set ${SIGNING_KEY} to the signing key of a signer that .lawcheck/law.yaml names`;

export type Signing = { signer: Signer | null } | { problem: ErrorItem };

// A run that records a pass the law would not count pays for calls that leave every file not-reviewed, so the key is checked before the first call.
export function signerOf(signers: ReadonlyMap<string, string> | null, text: string, again: string): Signing {
  if (signers === null) return { signer: null };
  const refused = (message: string, next: string): Signing => ({ problem: errorItem('not-a-signer', message, { next: thenRun(next, again) }) });
  if (text === '') return refused(`the law names signers and ${SIGNING_KEY} is not set, so this run could record no pass that counts`, SET_IT);
  const own = signingKey(text);
  if (own === null) return refused(`${SIGNING_KEY} holds no Ed25519 signing key: it takes 43 characters of base64url`, SET_IT);
  const name = [...signers].find(([, key]) => key === own.publicKey)?.[0];
  if (name !== undefined) return { signer: { name, key: own.key } };
  return refused(
    `the key in ${SIGNING_KEY} belongs to no signer of the law; its public key is ${own.publicKey}`,
    `ask the user whether to add a signer with this public key to signers in .lawcheck/law.yaml, or to set ${SIGNING_KEY} to the key of a signer the law names`,
  );
}
