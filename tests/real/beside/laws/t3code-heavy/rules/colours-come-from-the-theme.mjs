export function check({ files: [file] }) {
  if (/\.test\.tsx?$/.test(file.path)) return [];
  return file.lines.flatMap((text, at) => (/["'`(]#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/i.test(text) ? [{ line: at + 1, message: 'writes a colour by hand; take it from the theme' }] : []));
}
