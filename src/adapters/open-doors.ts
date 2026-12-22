import { diskDoor } from './disk/door.js';
import { gitDoor } from './git/door.js';
import { Git } from './git/git.js';
import { machineDoor } from './machine/door.js';
import type { StepRecord } from './machine/step-record.js';
import { ownFilesDoor } from './own-files/door.js';
import type { Env } from './processes/find-program.js';
import type { Lifetime } from './processes/lifetime.js';
import { providersDoor } from './providers/door.js';
import { readersDoor } from './readers/door.js';
import { rulesDoor } from './rule-host/door.js';
import { RuleHost } from './rule-host/rule-host.js';
import type { Print } from './rule-host/runners.js';
import { verdictsDoor } from './verdicts/door.js';

interface Outside {
  env: Env;
  record: StepRecord;
  lifetime: Lifetime;
  // Takes the lines that script rules print, with their keys and control characters as they came.
  print: Print;
}

// git remembers the program and the filters of its environment, and the rules the runners they started, so each run in one process opens doors of its own. git itself comes beside its door, for the thread that has another thread start it.
export function openDoors({ env, record, lifetime, print }: Outside) {
  const git = new Git(env, record, lifetime);
  const doors = {
    git: gitDoor(git),
    disk: diskDoor(lifetime),
    record,
    machine: machineDoor(),
    readers: readersDoor(record),
    verdicts: verdictsDoor(),
    providers: providersDoor(lifetime),
    ownFiles: ownFilesDoor(),
    rules: rulesDoor(new RuleHost({ record, lifetime, print })),
  };
  return { git, doors };
}
