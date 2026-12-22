export function check({ files: [file] }) {
  return file.lines.flatMap((text, at) => (/\bfrom ["'](?:\.\.\/){3}/.test(text) ? [{ line: at + 1, message: 'imports through three folders or more; use the alias of the app' }] : []));
}
