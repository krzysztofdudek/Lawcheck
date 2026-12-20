import type { RulesDoor } from '../../core/doors/rules.js';
import type { RunTools } from '../opening/run-tools.js';

export interface RunningTools extends RunTools {
  rules: RulesDoor;
}
