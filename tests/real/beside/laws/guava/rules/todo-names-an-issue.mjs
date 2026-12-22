export function check({ files: [file] }) {
  return file.lines.flatMap((text, at) => (/\b(?:TODO|FIXME)\b/.test(text) && !/#\d+/.test(text) ? [{ line: at + 1, message: 'a TODO without the number of its issue' }] : []));
}
