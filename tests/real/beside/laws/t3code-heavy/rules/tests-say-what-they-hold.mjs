export function check({ files: [file] }) {
  if (!/\.test\.tsx?$/.test(file.path)) return [];
  return file.lines.flatMap((text, at) => (/\b(?:it|test)(?:\.effect)?\(\s*["'`](?:works|should)\b/.test(text) ? [{ line: at + 1, message: 'names a test by "works" or "should"; say what holds' }] : []));
}
