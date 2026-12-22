import type { Hide } from '../../core/review/masking.js';
import { placeOfSetting, raiseStep } from '../../core/report/setting-steps.js';
import type { SettingPlaces } from '../../core/report/setting-steps.js';
import type { Asked } from '../../core/review/provider.js';

const FAILURE_LENGTH = 300;

export interface Ended {
  code: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
}

export function lastLine(text: string): string | null {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  return lines.length === 0 ? null : lines[lines.length - 1]!.trim();
}

// The keys are hidden before the reason is cut, since a key cut in half is found no more.
// What the caller knows beside how the program ended: the reason it reported itself, and where the settings were set.
interface Known {
  first?: string | null;
  from?: SettingPlaces;
}

export function programFailure(name: string, ended: Ended, hide: Hide, { first = null, from }: Known = {}): Asked {
  const said = first ?? lastLine(ended.stderr) ?? lastLine(ended.stdout);
  const reason = said ?? (ended.signal === null ? `${name} exited with ${ended.code}` : `${name} was ended by ${ended.signal}`);
  const how = ended.signal === null ? `ended with ${ended.code}` : `was ended by ${ended.signal}`;
  return {
    failure: [...hide(reason)].slice(0, FAILURE_LENGTH).join(''),
    resend: false,
    fix:
      said === null
        ? `ask the user to start ${name} by hand, since it ${how} and said nothing`
        : saidFix(name, from),
  };
}

function saidFix(name: string, from: SettingPlaces | undefined): string {
  const model = placeOfSetting('model', from);
  const first = `ask the user to do what ${name} says, such as signing in`;
  if (model.ask === '') return `${first}; when it is the model, set ${model.name} to a model ${name} has`;
  return `${first} or setting ${model.name} to a model ${name} has`;
}

export function plainOutput(name: string, hide: Hide, from?: SettingPlaces): (ended: Ended) => Asked {
  return (ended) => (ended.code === 0 ? { answer: ended.stdout } : programFailure(name, ended, hide, { from }));
}

export function timeoutFix(timeoutSeconds: number, from?: SettingPlaces): string {
  return `run it once more; when it runs out of time again, ${raiseStep('timeout', from, ` (now ${timeoutSeconds})`)}`;
}

export function noAnswerInTime(name: string, timeoutSeconds: number, from?: SettingPlaces): Asked {
  return {
    failure: `${name} gave no answer within ${timeoutSeconds} seconds`,
    resend: false,
    fix: timeoutFix(timeoutSeconds, from),
  };
}
