// Room for the longest path Windows allows, 32,767 UTF-16 units, each of which takes at most three bytes of UTF-8.
const TEXT_UNITS = 33_000;
const TEXT_BYTES = TEXT_UNITS * 3;
const SIZES = 8;
const WHAT = 16;
const FILE = WHAT + TEXT_BYTES;
const POOL = FILE + TEXT_BYTES;
const MEMORY = POOL + 8;
const SIZE = MEMORY + 8;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// The cell says whether the run holds memory it can give back. The run moves it between NONE and HELD, and the thread that watches the run from HELD to ASKED.
export const POOL_NONE = 0;
export const POOL_HELD = 1;
export const POOL_ASKED = 2;

export interface Step {
  at: number;
  what: string;
  file: string | null;
}

export function newProgress(): SharedArrayBuffer {
  return new SharedArrayBuffer(SIZE);
}

export function beatOf(shared: SharedArrayBuffer): Float64Array {
  return new Float64Array(shared, 0, 1);
}

export function poolOf(shared: SharedArrayBuffer): Int32Array {
  return new Int32Array(shared, POOL, 1);
}

// What the setting memory asks for, in bytes, or 0 while the run has read none. The command writes it once it has the settings.
export function memoryOf(shared: SharedArrayBuffer): Float64Array {
  return new Float64Array(shared, MEMORY, 1);
}

// A longer text keeps its start and its end, where a step names the rule it reads for.
function fit(text: string): string {
  if (text.length <= TEXT_UNITS) return text;
  const half = (TEXT_UNITS - 1) / 2;
  return `${text.slice(0, Math.floor(half))}…${text.slice(text.length - Math.ceil(half))}`;
}

export function writeStep(shared: SharedArrayBuffer, what: string, file: string): void {
  const sizes = new Int32Array(shared, SIZES, 2);
  sizes[0] = encoder.encodeInto(fit(what), new Uint8Array(shared, WHAT, TEXT_BYTES)).written;
  sizes[1] = encoder.encodeInto(fit(file), new Uint8Array(shared, FILE, TEXT_BYTES)).written;
}

export function lastStep(shared: SharedArrayBuffer): Step {
  const [what, file] = new Int32Array(shared, SIZES, 2);
  const text = (from: number, size: number) => decoder.decode(new Uint8Array(shared, from, TEXT_BYTES).slice(0, size));
  return { at: beatOf(shared)[0]!, what: text(WHAT, what!), file: file === 0 ? null : text(FILE, file!) };
}
