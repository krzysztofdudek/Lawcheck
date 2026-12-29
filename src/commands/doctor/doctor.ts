import { NoGit } from '../../core/doors/git.js';
import { errorItem, usage } from '../../core/report/errors.js';
import { doctorJson, doctorText } from '../../output/doctor.js';
import type { Check } from '../../output/doctor.js';
import { noWords, textFlag } from '../../steps/opening/args.js';
import type { Arguments } from '../../steps/opening/args.js';
import { environmentRefusal, gitNow } from '../../steps/opening/environment.js';
import { damagedRepository, findRoot } from '../../steps/opening/root.js';
import type { Answer, CommandContext } from '../../steps/running/command.js';
import { baseRow, lawChangeRow } from './change.js';
import { guardRow } from './guards.js';
import { gitRow, nodeRow } from './environment.js';
import { configRow, lawRow, typesRow } from './law.js';
import { readersRow } from './readers.js';
import { reviewerRow } from './reviewer.js';
import { failOf } from './rows.js';
import type { CheckStep, Found, Inputs, Row } from './rows.js';

interface Listed {
  id: string;
  needs: string[];
  step: CheckStep;
}

const LAW_FILE = 'law-file';

const CHECKS: readonly Listed[] = [
  { id: 'node', needs: [], step: nodeRow },
  { id: 'git', needs: [], step: gitRow },
  { id: 'law', needs: ['git'], step: lawRow },
  { id: 'config', needs: ['git', LAW_FILE], step: configRow },
  { id: 'types', needs: ['law'], step: typesRow },
  { id: 'base', needs: ['git', LAW_FILE], step: baseRow },
  { id: 'law-change', needs: ['base'], step: lawChangeRow },
  { id: 'guard', needs: ['git', 'law'], step: guardRow },
  { id: 'readers', needs: ['types'], step: readersRow },
  { id: 'reviewer', needs: ['law', 'config'], step: reviewerRow },
];

async function rowOf(step: CheckStep, inputs: Inputs, found: Found): Promise<Row> {
  try {
    return await step(inputs, found);
  } catch (error) {
    const fault = error instanceof NoGit ? errorItem('no-git', error.message, { next: error.next }) : damagedRepository(error);
    if (fault === null) throw error;
    return failOf([fault], inputs.tools.hide);
  }
}

export async function runChecks(inputs: Inputs): Promise<Check[]> {
  const root = findRoot(inputs.tools.disk, inputs.cwd);
  const found: Found = { root, law: null, kinds: null, files: [], read: null, config: null, typed: [], change: null };
  const passed = new Set(found.root === null ? [] : [LAW_FILE]);
  const checks: Check[] = [];
  for (const { id, needs, step } of CHECKS) {
    const missing = needs.find((need) => !passed.has(need));
    if (missing !== undefined) {
      checks.push({ id, state: 'skip', message: `needs ${missing === LAW_FILE ? 'law' : missing}`, next: null });
      continue;
    }
    const row = await rowOf(step, inputs, found);
    if (row.state === 'ok' || row.state === 'note') passed.add(id);
    checks.push({ id, ...row });
  }
  return checks;
}

export async function doctor(args: Arguments, { cwd, json, tools, runtime, programAt }: CommandContext): Promise<Answer> {
  const extra = noWords(args);
  if (extra !== null) return { errors: usage(extra).errors };
  const asked = { base: textFlag(args, '--base'), reviewer: args.flags.has('--reviewer') };
  const checks = await runChecks({ cwd, tools, env: tools.env, runtime, programAt, ...asked });
  // A refused environment leads the output, as it leads every other command's; the rows below still say what else holds.
  const refused = environmentRefusal(runtime, () => gitNow(tools.git, cwd));
  const stdout = json ? doctorJson(checks) : doctorText(checks, refused?.message ?? null, tools.hide);
  return { code: checks.some((check) => check.state === 'fail') ? 2 : 0, stdout };
}
