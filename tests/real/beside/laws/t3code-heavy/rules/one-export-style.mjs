export function check({ files: [file] }) {
  return file.lines.flatMap((text, at) => (/^export default\b/.test(text) ? [{ line: at + 1, message: 'exports by default; give the export a name' }] : []));
}
