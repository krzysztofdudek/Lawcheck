import type { RulesDoor } from '../../core/doors/rules.js';
import { rulesDeadline } from './clock.js';
import { copyOfRules } from './copy-of-rules.js';
import { linksOut, runnerProblem } from './root.js';
import type { RuleHost } from './rule-host.js';

export function rulesDoor(host: RuleHost): RulesDoor {
  return {
    runRule: (run) => host.runRule(run),
    runRules: (tasks, limit) => host.runRules(tasks, limit),
    rulesDeadline,
    runnerProblem,
    linksOut,
    copyOfRules,
  };
}
