import type { AnswerLimits } from '../protocol/runner-messages.js';
import { codePoints } from './error-text.js';

type Oversized = { kind: 'too-long'; count: number } | { kind: 'too-many'; count: number; chars: number };

// A list or a message past its limit is answered by its size alone, so it never crosses the channel whole.
export function oversized(value: unknown, limits: AnswerLimits): Oversized | null {
  if (!Array.isArray(value)) return null;
  let chars = 0;
  for (const item of value as unknown[]) {
    const message = typeof item === 'object' && item !== null ? (item as { message?: unknown }).message : undefined;
    if (typeof message !== 'string') continue;
    const length = codePoints(message);
    if (length > limits.messageChars) return { kind: 'too-long', count: length };
    chars += length;
  }
  return value.length > limits.findings || chars > limits.chars ? { kind: 'too-many', count: value.length, chars } : null;
}

// The tool reads the message, the file and the line of a finding and nothing else, so the other fields stay in the runner: a rule can pile any size into one, and only the message is held to a limit.
export function withoutExtras(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((item: unknown) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return item;
    const { message, file, line } = item as { message?: unknown; file?: unknown; line?: unknown };
    return { message, file, line };
  });
}
