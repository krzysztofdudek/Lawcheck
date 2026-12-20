import { diskDoor } from './adapters/disk/door.js';
import { gitDoor } from './adapters/git/door.js';
import { Git } from './adapters/git/git.js';
import { machineDoor } from './adapters/machine/door.js';
import { StepRecord } from './adapters/machine/step-record.js';
import { ownFilesDoor } from './adapters/own-files/door.js';
import { Lifetime } from './adapters/processes/lifetime.js';
import { providersDoor } from './adapters/providers/door.js';
import { readersDoor } from './adapters/readers/door.js';
import { rulesDoor } from './adapters/rule-host/door.js';
import { RuleHost } from './adapters/rule-host/rule-host.js';
import { verdictsDoor } from './adapters/verdicts/door.js';
import { safeText } from './core/text/escapes.js';
import { addKeys, hide, keyEnvironment } from './keys.js';
import { providerOf } from './steps/running/provider.js';
import type { RunningTools } from './steps/running/running-tools.js';

export const record = new StepRecord();
export const lifetime = new Lifetime(process.env);
export const git = new Git(process.env, record, lifetime);
const print = (lines: string) => process.stderr.write(safeText(hide(lines)) + '\n');

export const tools: RunningTools = {
  git: gitDoor(git),
  disk: diskDoor(lifetime),
  record,
  machine: machineDoor(),
  readers: readersDoor(record),
  verdicts: verdictsDoor(),
  providers: providersDoor(lifetime),
  ownFiles: ownFilesDoor(),
  rules: rulesDoor(new RuleHost({ record, lifetime, print })),
  get env() {
    return keyEnvironment();
  },
  hide,
  addKeys,
  hideKeysOf: (config) => void providerOf(tools, config, keyEnvironment()),
};

process.on('exit', () => lifetime.endAll());
