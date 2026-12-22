import { thenRun } from '../../core/report/next-steps.js';
import { placeOfSetting } from '../../core/report/setting-steps.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import { checkAnswer } from '../../core/review/answer.js';
import type { Provider } from '../../core/review/provider.js';
import type { Hide } from '../../core/review/masking.js';
import { plural } from '../../core/text/numbers.js';
import { providerOf } from '../../steps/running/provider.js';
import { fail, ok, stepTo } from './rows.js';
import type { Found, Inputs, Row } from './rows.js';
import { present } from '../../core/text/present.js';

const TEST_PROMPT = 'Answer with this JSON object and nothing else: {"verdict": "pass", "findings": []}';
const ANSWER_SHOWN = 200;
const SET_REVIEWER = 'ask the user to set reviewer.provider and reviewer.model in .lawcheck/config.yaml';
const NONE_NEEDED = 'no reviewer rule, so no reviewer is needed';

function unsetRow(count: number, asked: boolean): Row {
  if (asked) return fail('no reviewer is set, so --reviewer has nothing to call', stepTo(thenRun(SET_REVIEWER, 'lawcheck doctor --reviewer')));
  if (count === 0) return ok(NONE_NEEDED);
  return fail(`${plural(count, 'reviewer rule')} and no reviewer set, so their files stay not-reviewed`, stepTo(thenRun(SET_REVIEWER, 'lawcheck doctor')));
}

async function probed(provider: Provider): Promise<{ at: string } | { problem: string; fix: string }> {
  const problem = provider.ready();
  if (problem !== null) return { problem, fix: provider.fix() };
  if (provider.probe === undefined) return { at: '' };
  const found = await provider.probe();
  return 'problem' in found ? found : { at: ` at ${found.at}` };
}

function anotherModel(from: ReviewerConfig['from']): string {
  const { ask, name } = placeOfSetting('model', from);
  return ask === '' ? `check ${name} or choose another model` : `${ask}check ${name} or to choose another model`;
}

async function testCall(provider: Provider, named: string, hide: Hide, from: ReviewerConfig['from']): Promise<Row> {
  const asked = await provider.ask(TEST_PROMPT);
  if ('failure' in asked) {
    return fail(`${named} did not answer a test call: ${hide(asked.failure)}`, stepTo(thenRun(asked.fix, 'lawcheck doctor --reviewer')));
  }
  const checked = checkAnswer(asked.answer, 0);
  if (!('problem' in checked) && checked.verdict === 'pass') return ok(`${named} answered a test call`);
  const what = 'problem' in checked ? 'answered with no verdict' : 'answered fail to a test call that asks for pass';
  const next = thenRun(anotherModel(from), 'lawcheck doctor --reviewer');
  return fail(`${named} ${what}: ${[...hide(asked.answer)].slice(0, ANSWER_SHOWN).join('')}`, stepTo(next));
}

export async function reviewerRow({ tools, env, reviewer: asked }: Inputs, found: Found): Promise<Row> {
  const config = present(found.config);
  const count = present(found.kinds).reviewers.size;
  if (config.provider === null) return unsetRow(count, asked);
  if (count === 0 && !asked) return ok(NONE_NEEDED);
  const provider = present(providerOf(tools, config, env));
  const named = `${plural(count, 'reviewer rule')}; ${config.provider}`;
  const place = await probed(provider);
  if ('problem' in place) return fail(`${named} cannot be called: ${place.problem}`, stepTo(thenRun(place.fix, 'lawcheck doctor')));
  if (asked) return testCall(provider, named, tools.hide, config.from);
  return ok(`${named} can be called${place.at} (lawcheck doctor --reviewer makes one call)`);
}
