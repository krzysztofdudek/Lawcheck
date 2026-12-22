function forbidden(permission: unknown, path: string | null): string {
  switch (permission) {
    case 'FileSystemRead':
      return `reads ${path ?? 'a path'} outside the root and Lawcheck's folder, and a rule may read nothing else`;
    case 'FileSystemWrite':
      return `writes ${path ?? 'a file'}, and a rule may write no file`;
    case 'ChildProcess':
      return 'starts a program, and a rule may start none';
    case 'WorkerThreads':
      return 'starts a worker thread, and a rule may start none';
    case 'Addon':
      return 'loads a native add-on, and a rule may load none';
    case 'WASI':
      return 'starts WASI, and a rule may not';
    case 'Net':
      return 'uses the network, which is closed to script rules';
    default:
      return `does what the runner does not allow (${String(permission)})`;
  }
}

// Node's refusal names a flag of the runner's own command line, which the user cannot pass; the permission and the path it carries say what the rule did.
function refused(error: unknown): string | null {
  const thrown: unknown = Object(error ?? {});
  const read = (name: string): unknown => (typeof thrown === 'object' && thrown !== null ? Reflect.get(thrown, name) : undefined);
  const [code, permission, resource, message] = [read('code'), read('permission'), read('resource'), read('message')];
  if (code === 'ERR_UNKNOWN_BUILTIN_MODULE' && typeof message === 'string' && message.endsWith(' node:sqlite')) return 'imports node:sqlite, and a rule may not';
  if (code !== 'ERR_ACCESS_DENIED') return null;
  return forbidden(permission, typeof resource === 'string' && resource !== '' ? resource : null);
}

const NO_STRING_FORM = 'a value with no string form';

// MESSAGE_CHARS of src/core/report/limits.ts, the limit of a finding's message, holds what a rule throws too, so a line of megabytes never crosses the channel.
const SHOWN_CHARS = 4096;

function leadingLine(message: string): string {
  let start = 0;
  for (;;) {
    const end = message.indexOf('\n', start);
    const line = (end < 0 ? message.slice(start) : message.slice(start, end)).replace(/\r$/, '');
    if (line !== '' || end < 0) return line;
    start = end + 1;
  }
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return String(error.message);
  if (typeof error === 'object' && error !== null) {
    const message: unknown = Reflect.get(error, 'message');
    if (typeof message === 'string' && message !== '') return message;
  }
  return String(error);
}

// The count of points in src/core/text/numbers.ts, since a message's limit counts code points and the runner imports nothing of Lawcheck beyond src/protocol/.
export function codePoints(text: string): number {
  let count = text.length;
  for (let i = 1; i < text.length; i++) {
    const low = text.charCodeAt(i);
    if (low >= 0xdc00 && low <= 0xdfff) {
      const high = text.charCodeAt(i - 1);
      if (high >= 0xd800 && high <= 0xdbff) count--;
    }
  }
  return count;
}

function cut(line: string): string {
  const length = codePoints(line);
  if (length <= SHOWN_CHARS) return line;
  let end = 0;
  for (let taken = 0; taken < SHOWN_CHARS; taken++) end += (line.codePointAt(end) ?? 0) > 0xffff ? 2 : 1;
  return `${line.slice(0, end)}… (cut: ${(length - SHOWN_CHARS).toLocaleString('en-US')} more characters)`;
}

// A value can have no string form (an object without a prototype, an array holding a symbol), so its text is the reason JavaScript gives for that.
export function errorText(error: unknown): string {
  try {
    const named = refused(error);
    if (named !== null) return named;
    const line = leadingLine(messageOf(error));
    if (line !== '') return cut(line);
    return error instanceof Error ? 'an error with no message' : 'a value whose text is empty';
  } catch (reason) {
    try {
      if (reason instanceof Error) return cut(leadingLine(String(reason.message)));
    } catch {
      // A rule may throw an object whose message getter throws in turn, and nothing it holds can be trusted then.
      return NO_STRING_FORM;
    }
    return NO_STRING_FORM;
  }
}
