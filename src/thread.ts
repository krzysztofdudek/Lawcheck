import { Git } from './adapters/git/git.js';
import { StepRecord } from './adapters/machine/step-record.js';
import { Lifetime } from './adapters/processes/lifetime.js';
import { RuleHost } from './adapters/rule-host/rule-host.js';
import { safeText } from './core/text/escapes.js';
import { addKeys, hide, keyEnvironment } from './keys.js';
import { providerOf } from './steps/running/provider.js';
import type { RunningTools } from './steps/running/running-tools.js';

export const record = new StepRecord();
export const lifetime = new Lifetime(process.env);
export const git = new Git(process.env, record, lifetime);

export const tools: RunningTools = {
  git,
  record,
  rules: new RuleHost({ record, lifetime, print: (lines) => process.stderr.write(safeText(hide(lines)) + '\n') }),
  get env() {
    return keyEnvironment();
  },
  hide,
  addKeys,
  hideKeysOf: (config) => void providerOf(tools, config, keyEnvironment()),
};

process.on('exit', () => lifetime.endAll());
