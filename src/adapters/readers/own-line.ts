// Runes ends a line at a lone CR too, while a file's lines here end only at LF and CRLF (the lines of docs/script-rules.md), so its line is moved to the line that holds its start.
export function ownLine(content: string): (line: number) => number {
  if (!/\r(?!\n)/.test(content)) return (line) => line;
  const starts = [1];
  let lf = 0;
  for (let i = 0; i < content.length; i++) {
    const c = content.charCodeAt(i);
    if (c === 10) lf++;
    if (c === 10 || (c === 13 && content.charCodeAt(i + 1) !== 10)) starts.push(lf + 1);
  }
  return (line) => starts[line - 1] ?? line;
}
