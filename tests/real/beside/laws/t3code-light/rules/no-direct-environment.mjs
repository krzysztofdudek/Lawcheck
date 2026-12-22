export function check({ files: [file] }) {
  if (/\.test\.tsx?$/.test(file.path)) return [];
  return file.lines.flatMap((text, at) => (/\bprocess\.env\b/.test(text) ? [{ line: at + 1, message: 'reads the environment; take the value from the settings' }] : []));
}
