import type { RuleHost } from '../../adapters/rule-host/rule-host.js';
import type { RunTools } from '../opening/run-tools.js';

export interface RunningTools extends RunTools {
  rules: RuleHost;
}
