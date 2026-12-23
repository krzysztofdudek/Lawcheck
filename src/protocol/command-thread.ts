export interface CommandStart<Port> {
  argv: string[];
  cwd: string;
  progress: SharedArrayBuffer;
  git: Port;
  gitFlag: SharedArrayBuffer;
  guard: Port;
  guardWritten: SharedArrayBuffer;
}

export type FromCommand =
  | { kind: 'warn'; line: string }
  | { kind: 'stderr'; text: string }
  | { kind: 'done'; code: number; stdout: Uint8Array; limit: boolean };

export function readCommandStart<Port>(data: unknown): CommandStart<Port> {
  return data as CommandStart<Port>;
}

export function readFromCommand(message: unknown): FromCommand {
  return message as FromCommand;
}
