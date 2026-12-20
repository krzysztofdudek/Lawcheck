// Every next step that ends in another command is written here, so the text an agent acts on has one form.
const CHECK = 'lawcheck check';

export function andThen(step: string, after: string): string {
  return `${step}, then ${after}`;
}

export function thenRun(step: string, command: string): string {
  return andThen(step, `run ${command}`);
}

export function thenCheck(step: string): string {
  return thenRun(step, CHECK);
}

export function thenAgain(step: string, command: string): string {
  return thenRun(step, `lawcheck ${command} again`);
}

// A step written for check names the command that ran instead, when another command ran.
export function forCommand(text: string, command: string): string {
  if (command === 'check') return text;
  const at = text.indexOf(`then run ${CHECK}`);
  return at < 0 ? text : `${text.slice(0, at)}then run lawcheck ${command} again`;
}
