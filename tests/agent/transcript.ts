import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export const LARGEST_FILE = 50000;

export const ARM_EVENTS: Record<string, string[]> = { edit: ['edit'], stop: ['prompt', 'stop'] };

export interface LogLine {
  caller: string;
  args: string[];
  exit: number;
  errors: string[];
}

export function points(text: string, max: number): string {
  return [...text].slice(0, max).join('');
}

export const CALLS_LAWCHECK = /(?:^|[;&|(`\n{]|\$\()\s*(?:(?:[A-Za-z_][A-Za-z0-9_]*=\S*|command|exec|env|time|nohup)\s+)*(?:\S*\/)?lawcheck(?=$|[\s;&|)`}])/;

export function runsLawcheck(command: string): boolean {
  return CALLS_LAWCHECK.test(command);
}

export function errorOf(arm: string, transcript: Transcript, lines: LogLine[], { files, timedOut }: { files: Record<string, string | null>; timedOut: boolean }): string | null {
  const plugins: any[] = transcript.init?.plugins ?? [];
  const servers: any[] = transcript.init?.mcp_servers ?? [];
  if (timedOut) return 'the 15 minutes';
  if (transcript.init === null || !plugins.some((p) => p?.name === 'lawcheck') || servers.length > 0) return 'an init event that lists no plugin named lawcheck, or an MCP server';
  if (transcript.result === null || transcript.result.is_error === true) return 'a result event that is missing or has is_error true';
  if (lines.some((line) => line.caller !== 'agent' && !ARM_EVENTS[arm]!.includes(line.caller))) return "a log line whose caller is not agent and not one of the arm's events";
  if (transcript.bashCommands.some(runsLawcheck) && !lines.some((line) => line.caller === 'agent')) return 'a Bash call that runs lawcheck while the log holds no agent line';
  if (Object.values(files).some((text) => text !== null && [...text].length > LARGEST_FILE)) return 'a final file of more than 50,000 characters';
  return null;
}

export function settleFolder(folder: string, error: string | null, keep: boolean): string | null {
  if (keep) return folder;
  if (error === null) {
    rmSync(folder, { recursive: true, force: true });
    return null;
  }
  for (const entry of readdirSync(folder)) {
    if (entry !== 'transcript.jsonl' && entry !== 'log.jsonl') rmSync(join(folder, entry), { recursive: true, force: true });
  }
  return folder;
}

export interface Transcript {
  init: any | null;
  result: any | null;
  bashCommands: string[];
}

export function readTranscript(text: string): Transcript {
  const out: Transcript = { init: null, result: null, bashCommands: [] };
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    let event: any;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event.type === 'system' && event.subtype === 'init' && out.init === null) out.init = event;
    if (event.type === 'result') out.result = event;
    if (event.type === 'assistant') out.bashCommands.push(...bashOf(event));
  }
  return out;
}

export function bashOf(event: any): string[] {
  return (event.message?.content ?? []).filter((part: any) => part?.type === 'tool_use' && part.name === 'Bash' && typeof part.input?.command === 'string').map((part: any) => part.input.command);
}

export function readLog(file: string): LogLine[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line));
}

export function replacePaths(text: string, paths: string[]): string {
  let out = text;
  for (const path of [...new Set(paths)].sort((a, b) => b.length - a.length)) out = out.split(path).join('<work>');
  return out;
}
