export type Reason = 'unfollowed' | 'unowned';

export type Answer =
  | { kind: 'file'; file: string }
  | { kind: 'outside' }
  | { kind: 'ambiguous'; what: string; candidates: string[] }
  | { kind: 'none'; what: string; reason: Reason | null; candidates: string[] };

export interface Use {
  line: number;
  answer: Answer;
  // What a use that leaves the repository names; the answer of every other kind says its own place.
  outsideName?: string;
}
