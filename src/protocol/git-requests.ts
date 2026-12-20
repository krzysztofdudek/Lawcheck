export interface GitRequest {
  program: string;
  root: string;
  args: string[];
  env: Record<string, string | undefined>;
  input?: Uint8Array;
}

export interface GitReply {
  error: { code: string | null; message: string } | null;
  status: number | null;
  signal: string | null;
  stdout: Uint8Array;
  stderr: Uint8Array;
}

export function readGitRequest(message: unknown): GitRequest {
  return message as GitRequest;
}

export function readGitReply(message: unknown): GitReply {
  return message as GitReply;
}
