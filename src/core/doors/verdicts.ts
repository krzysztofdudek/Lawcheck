import type { KeyObject } from 'node:crypto';
import { FILE_TEXT_BYTES } from '../report/limits.js';
import { VERDICTS } from '../report/paths.js';
import type { AnswerFinding } from '../review/answer.js';
import type { Hide } from '../review/masking.js';
import { mib } from '../text/numbers.js';
import { Unwritable } from './disk.js';

export class VerdictsUnreadable extends Error {
  constructor(readonly cause: string) {
    super(`${VERDICTS} cannot be read (${cause})`);
  }
}

// A pass is a hash of what it judged, so no step removes only the passes this tree does not need, and passes another branch needs come back through the union merge.
export const FULL_NEXT = `ask the user how to make room in ${VERDICTS}: its passes are hashes, so none can be told apart by hand`;

export class VerdictsFull extends Unwritable {
  constructor() {
    super(VERDICTS, `with the passes of this run it would hold more than ${mib(FILE_TEXT_BYTES)}, the most a run reads of it`, FULL_NEXT);
  }
}

export interface Signer {
  name: string;
  key: KeyObject;
}

export interface Passes {
  has(pair: string): boolean;
  uncounted(pair: string): boolean;
  keptFailure(key: string, rule: string, lineCount: number): AnswerFinding[] | null;
}

export interface VerdictWriting {
  readonly added: number;
  ready(rules?: string[]): void;
  pass(key: string, rule: string): Promise<void>;
  failure(key: string, rule: string, findings: AnswerFinding[]): Promise<void>;
  done(): Promise<unknown>;
}

export interface VerdictsDoor {
  readPasses(root: string, signers: ReadonlyMap<string, string> | null): Passes;
  countPasses(root: string, needed: Set<string>): { held: number; needed: number };
  signingKey(text: string): { key: KeyObject; publicKey: string } | null;
  writer(root: string, hide: Hide, signer: Signer | null): VerdictWriting;
}
