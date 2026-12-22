import type { Hide } from '../../core/review/masking.js';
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
export function programFailure(name: string, ended: Ended, hide: Hide, first: string | null = null): Asked {
  const said = first ?? lastLine(ended.stderr) ?? lastLine(ended.stdout);
  const reason = said ?? (ended.signal === null ? `${name} exited with ${ended.code}` : `${name} was ended by ${ended.signal}`);
  const how = ended.signal === null ? `ended with ${ended.code}` : `was ended by ${ended.signal}`;
  return {
    failure: [...hide(reason)].slice(0, FAILURE_LENGTH).join(''),
    resend: false,
    fix:
      said === null
        ? `ask the user to start ${name} by hand, since it ${how} and said nothing`
        : `ask the user to do what ${name} says, such as signing in or setting reviewer.model in .lawcheck/config.yaml to a model ${name} has`,
  };
}

export function plainOutput(name: string, hide: Hide): (ended: Ended) => Asked {
  return (ended) => (ended.code === 0 ? { answer: ended.stdout } : programFailure(name, ended, hide));
}

export function timeoutFix(timeoutSeconds: number): string {
  return `run it once more; when it runs out of time again, ask the user to raise reviewer.timeout (now ${timeoutSeconds}) in .lawcheck/config.yaml`;
}

export function noAnswerInTime(name: string, timeoutSeconds: number): Asked {
  return {
    failure: `${name} gave no answer within ${timeoutSeconds} seconds`,
    resend: false,
    fix: timeoutFix(timeoutSeconds),
  };
}
