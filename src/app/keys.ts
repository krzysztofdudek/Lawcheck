import { SIGNING_KEY, hidden, hiddenInJson } from '../core/review/masking.js';

type Env = Record<string, string | undefined>;

// The environment key goes to whichever HTTP provider is configured, so it is hidden in every run; the configured provider adds the keys it would send or pass on once the config is read.
const KEY_VARIABLES = ['LAWCHECK_REVIEWER_KEY'];
// The key of one reviewer of `reviewers`; in any letter case, since Windows reads variables so.
const NAMED_KEY = /^LAWCHECK_REVIEWER_KEY_/i;

// The environment a run started with and the keys it hides, so that two runs in one process share neither.
export class Keys {
  private known: string[] = [];
  private from: Env = {};

  constructor(env: Env = {}) {
    this.use(env);
  }

  get env(): Env {
    return this.from;
  }

  readonly use = (env: Env): void => {
    this.from = env;
    const named = Object.keys(env).filter((name) => NAMED_KEY.test(name));
    this.known = [...KEY_VARIABLES, ...named, SIGNING_KEY].map((name) => env[name] ?? '').filter((key) => key !== '');
  };

  readonly add = (keys: string[]): void => {
    this.known = [...new Set([...this.known, ...keys])];
  };

  readonly hide = (text: string): string => hidden(text, this.known);

  readonly hiddenJson = (text: string): string => hiddenInJson(text, this.known);
}
