export function check({ files: [file] }) {
  return file.lines.flatMap((text, at) => (/(?:eslint|oxlint)-disable|@ts-(?:ignore|expect-error|nocheck)/.test(text) ? [{ line: at + 1, message: 'silences the linter or the compiler' }] : []));
}
