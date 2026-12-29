import { placeOfSetting, thenRun } from '../../core/report/next-steps.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import { checkAnswer } from '../../core/review/answer.js';
import type { Provider } from '../../core/review/provider.js';
import type { Hide } from '../../core/review/masking.js';
import { plural } from '../../core/text/numbers.js';
import { providerOf } from '../../steps/running/provider.js';
import { configOf } from '../../steps/running/portion/review-state.js';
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

// What one reviewer answered: the words about it, and the step when something stands in the way.
interface Outcome {
  said: string;
  step: string | null;
}

async function testCall(provider: Provider, who: string, hide: Hide, from: ReviewerConfig['from']): Promise<Outcome> {
  const asked = await provider.ask(TEST_PROMPT);
  if ('failure' in asked) {
    return { said: `${who} did not answer a test call: ${hide(asked.failure)}`, step: thenRun(asked.fix, 'lawcheck doctor --reviewer') };
  }
  const checked = checkAnswer(asked.answer, 0);
  if (!('problem' in checked) && checked.verdict === 'pass') return { said: `${who} answered a test call`, step: null };
  const what = 'problem' in checked ? 'answered with no verdict' : 'answered fail to a test call that asks for pass';
  const next = thenRun(anotherModel(from), 'lawcheck doctor --reviewer');
  return { said: `${who} ${what}: ${[...hide(asked.answer)].slice(0, ANSWER_SHOWN).join('')}`, step: next };
}

interface Reached {
  who: string;
  config: ReviewerConfig;
  provider: Provider;
  place: { at: string } | { problem: string; fix: string };
}

async function reviewerReached(tools: Inputs['tools'], config: ReviewerConfig, env: Inputs['env']): Promise<Reached> {
  const provider = present(providerOf(tools, config, env));
  const who = config.name === undefined ? String(config.provider) : `${config.name}: ${config.provider}`;
  return { who, config, provider, place: await probed(provider) };
}

// The reviewers a rule goes to, in the order of the config; with no reviewer rule, the default alone.
function inUse(found: Found): ReviewerConfig[] {
  const config = present(found.config);
  const { named = null } = found;
  const rules = [...present(found.kinds).reviewers.keys()];
  if (named === null || rules.length === 0) return [config];
  const used = new Set(rules.map((rule) => configOf({ law: present(found.law), config, named }, rule)));
  return [...named.values()].filter((one) => used.has(one));
}

function answersRow(rules: string, outcomes: Outcome[], tail: string): Row {
  const message = [rules, ...outcomes.map(({ said }) => said)].join('; ');
  const first = outcomes.find(({ step }) => step !== null);
  return first?.step == null ? ok(`${message}${tail}`) : fail(message, stepTo(first.step));
}

async function calls(tools: Inputs['tools'], reached: Reached[]): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  for (const { who, provider, config, place } of reached) {
    if ('problem' in place) outcomes.push(unreached(who, place));
    else outcomes.push(await testCall(provider, who, tools.hide, config.from));
  }
  return outcomes;
}

function unreached(who: string, { problem, fix }: { problem: string; fix: string }): Outcome {
  return { said: `${who} cannot be called: ${problem}`, step: thenRun(fix, 'lawcheck doctor') };
}

export async function reviewerRow({ tools, env, reviewer: asked }: Inputs, found: Found): Promise<Row> {
  const config = present(found.config);
  const count = present(found.kinds).reviewers.size;
  if (config.provider === null) return unsetRow(count, asked);
  if (count === 0 && !asked) return ok(NONE_NEEDED);
  const reached: Reached[] = [];
  for (const one of inUse(found)) reached.push(await reviewerReached(tools, one, env));
  const rules = plural(count, 'reviewer rule');
  if (asked) return answersRow(rules, await calls(tools, reached), '');
  const outcomes = reached.map(({ who, place }) => ('problem' in place ? unreached(who, place) : { said: `${who} can be called${place.at}`, step: null }));
  const each = config.name === undefined ? '' : ' to each';
  return answersRow(rules, outcomes, ` (lawcheck doctor --reviewer makes one call${each})`);
}
