// A signature is 64 bytes in base64url without padding: the last of its 86 characters carries 2 bits and four zero bits, so one spelling per signature.
const LINE = /^([0-9a-f]{32} [a-z0-9]+(?:-[a-z0-9]+)*)(?: ([a-z0-9]+(?:-[a-z0-9]+)*) ([A-Za-z0-9_-]{85}[AQgw]))?$/;

export interface VerdictLine {
  // The review hash and the rule id with one space between: the line without its signer, and what a signature covers.
  pair: string;
  signature: { name: string; text: string } | null;
}

function withoutReturn(line: string): string {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

export function verdictLines(text: string): string[] {
  return text.split('\n').map(withoutReturn).filter((line) => LINE.test(line));
}

export function readVerdictLine(line: string): VerdictLine | null {
  const read = LINE.exec(withoutReturn(line));
  if (read === null) return null;
  const [, pair, name, text] = read;
  return { pair: pair!, signature: name === undefined ? null : { name, text: text! } };
}
