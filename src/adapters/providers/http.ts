import type { Hide } from '../../core/review/masking.js';
import type { Resend } from '../../core/review/provider.js';
import { checkStep, placeOfSetting } from '../../core/report/next-steps.js';
import type { SettingPlaces } from '../../core/report/next-steps.js';
import { keyFix } from './env.js';
import { timeoutFix } from './program-answer.js';

export type Posted = { body: unknown } | { failure: string; resend: Resend; fix: string };

export const MAX_REPLY_BYTES = 4 * 1024 * 1024;

interface Where {
  base: string;
  // Whether LAWCHECK_REVIEWER_ENDPOINT gave the address, and not the provider itself.
  fromVariable: boolean;
  keyName: string | null;
  // The time this call may take, which after an earlier call is less than the limit a failure names.
  seconds: number;
  timeoutSeconds: number;
  from?: SettingPlaces;
}

export interface Call extends Partial<Where> {
  timeoutSeconds: number;
  hide: Hide;
}

export interface Request {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

function errorMessage(text: string, hide: Hide): string | null {
  try {
    const body = JSON.parse(text) as { error?: { message?: unknown } | string };
    const message = typeof body?.error === 'string' ? body.error : body?.error?.message;
    return typeof message === 'string' && message.trim() !== '' ? lineOf(hide(message)).slice(0, 200) : null;
  } catch {
    // A body that is no JSON carries no message, so the status alone is reported.
    return null;
  }
}

function lineOf(message: unknown): string {
  return typeof message === 'string' ? (message.split(/\r?\n/)[0] ?? '') : '';
}

function hasCredentials(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.username !== '' || parsed.password !== '' || /^[^/?#]*\/\/[^/?#]*@/.test(url);
  } catch {
    // fetch refuses a URL that does not parse, so nothing of it is sent.
    return false;
  }
}

export function cause(error: unknown): string {
  const err = error as { message?: unknown; cause?: { code?: unknown; message?: unknown } | null } | null;
  const code = err?.cause?.code;
  const first =
    typeof code === 'string' && /^[A-Z0-9_]+$/.test(code)
      ? code
      : (err?.cause !== undefined && err?.cause !== null && lineOf(err.cause.message)) || lineOf(err?.message) || 'an unknown error';
  return first.slice(0, 200);
}

// The connection was made and then lost, so the address can be reached.
const LOST = new Set(['ECONNRESET', 'UND_ERR_SOCKET', 'terminated', 'other side closed']);

export function noAnswer(why: string, base: string): string {
  if (why === 'ECONNREFUSED') return `nothing answers at ${base}: the connection was refused (${why})`;
  if (why === 'ENOTFOUND' || why === 'EAI_AGAIN') return `the host of ${base} is not found (${why})`;
  if (why === 'bad port') return `${base} names a port that fetch refuses to call (${why})`;
  if (why === 'ETIMEDOUT' || why === 'EHOSTUNREACH' || why === 'ENETUNREACH') return `${base} cannot be reached from this machine (${why})`;
  if (LOST.has(why)) return `the connection to ${base} ended before the reply did (${why})`;
  return `the connection to ${base} gave no answer (${why})`;
}

// A model that takes no temperature but its own refuses the one the user set, and says so in its reply.
function refusesTemperature(status: number, message: string | null, { from }: Where): boolean {
  return (status === 400 || status === 422) && from?.temperature !== undefined && /temperature/i.test(message ?? '');
}

function temperatureFix({ from }: Where): string {
  const { ask, name } = placeOfSetting('temperature', from);
  return `${ask === '' ? `unset ${name}` : `${ask}take ${name} out`}, so that the model runs at its own temperature`;
}

function statusFix(status: number, message: string | null, where: Where): string {
  if (status === 401 || status === 403) {
    if (where.keyName !== null) return `check the key in ${where.keyName}`;
    const { ask, name } = placeOfSetting('provider', where.from);
    return `the server at ${where.base} wants a key, which this provider never sends; ${ask}set ${name} to openai-compatible and LAWCHECK_REVIEWER_KEY to the key`;
  }
  if (status === 404) {
    const model = checkStep('model', where.from);
    return where.fromVariable ? `check LAWCHECK_REVIEWER_ENDPOINT, ${where.base}; when the address is right, ${model}` : model;
  }
  if (refusesTemperature(status, message, where)) return temperatureFix(where);
  if (status === 429) return "wait until the provider's rate limit allows another call";
  if (status >= 300 && status < 400) return 'set LAWCHECK_REVIEWER_ENDPOINT to the address that answers without a redirect';
  if (status >= 500) return `wait until the reviewer at ${where.base} works again`;
  return "the reply above is the provider's own; when it does not say what to change, ask the user";
}

const CERTIFICATE = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY/;

function noConnectionFix(why: string, { base, fromVariable, keyName }: Where): string {
  if (CERTIFICATE.test(why)) return `ask the user to check the certificate of ${base}, which this machine does not accept; NODE_EXTRA_CA_CERTS can name the file of a certificate to trust`;
  if (fromVariable) return `start the server at ${base}, or correct LAWCHECK_REVIEWER_ENDPOINT`;
  // Ollama alone sends no key, and its own address is a server of this machine, which the network has no part in.
  if (keyName === null) return `start the Ollama server at ${base}, or set LAWCHECK_REVIEWER_ENDPOINT to the address where it runs`;
  return `check the network of this machine: ${LOST.has(why) ? `the connection to ${base} was lost` : `${base} cannot be reached`}`;
}

async function readCapped(response: Response): Promise<string | null> {
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_REPLY_BYTES) {
      // The reply is already refused as too large, and a cancel that fails changes nothing of that.
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

type Sent = { response: Response; text: string } | { failure: string; resend: Resend; fix: string };

async function exchange(url: string, init: RequestInit, where: Where): Promise<Sent> {
  if (hasCredentials(url)) return { failure: 'the address of the reviewer holds a user or a password, so no request is sent', resend: false, fix: 'take the user and the password out of LAWCHECK_REVIEWER_ENDPOINT, and set LAWCHECK_REVIEWER_KEY to the key' };
  const signal = AbortSignal.timeout(Math.max(1, Math.round(where.seconds * 1000)));
  try {
    const response = await fetch(url, { ...init, redirect: 'manual', signal });
    const text = await readCapped(response);
    if (text === null) {
      return { failure: `the reply holds more than ${MAX_REPLY_BYTES / 1024 / 1024} MiB, so it is not read`, resend: false, fix: `check that ${where.base} is the address of the provider's API` };
    }
    return { response, text };
  } catch (error) {
    const name = (error as { name?: string })?.name;
    if (name === 'TimeoutError' || name === 'AbortError' || signal.aborted) {
      return {
        failure: `the reviewer gave no answer within ${where.timeoutSeconds} seconds`,
        resend: false,
        fix: timeoutFix(where.timeoutSeconds, where.from),
      };
    }
    const why = cause(error);
    return { failure: noAnswer(why, where.base), resend: 'at-once', fix: noConnectionFix(why, where) };
  }
}

function whereOf(url: string, call: Call): Where {
  const { base = url, fromVariable = false, keyName = 'LAWCHECK_REVIEWER_KEY', timeoutSeconds, seconds = timeoutSeconds, from } = call;
  return { base, fromVariable, keyName, from, timeoutSeconds, seconds: Math.min(timeoutSeconds, seconds) };
}

export async function post({ url, headers, body }: Request, call: Call): Promise<Posted> {
  const where = whereOf(url, call);
  if (Object.values(headers).some((value) => /[^ -~]/.test(value))) {
    return { failure: 'a header of the request holds a character a header cannot carry, so no request is sent', resend: false, fix: keyFix(where.keyName ?? 'LAWCHECK_REVIEWER_KEY') };
  }
  const init = { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) };
  const sent = await exchange(url, init, where);
  if ('failure' in sent) return sent;
  const { response, text } = sent;
  if (response.status < 200 || response.status > 299) {
    const status = `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`;
    const message = errorMessage(text, call.hide);
    return {
      failure: message === null ? status : `${status}: ${message}`,
      resend: response.status === 429 ? 'after-2s' : false,
      fix: statusFix(response.status, message, where),
    };
  }
  try {
    return { body: JSON.parse(text) as unknown };
  } catch {
    // The parser's own words give an agent nothing to act on; the failure names the address to check.
    return { failure: `HTTP ${response.status}, and the reply is no JSON`, resend: false, fix: `check that ${where.base} is the address of the provider's API` };
  }
}

type Got = { failure: string; fix: string } | { status: number };

export async function get(url: string, timeoutSeconds: number, base: string): Promise<Got> {
  const sent = await exchange(url, { method: 'GET' }, { base, fromVariable: false, keyName: null, seconds: timeoutSeconds, timeoutSeconds });
  if ('failure' in sent) return { failure: sent.failure, fix: `start the server at ${base}, or set LAWCHECK_REVIEWER_ENDPOINT to the address where it runs` };
  return { status: sent.response.status };
}
