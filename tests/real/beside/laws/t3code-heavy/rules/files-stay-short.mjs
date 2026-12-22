const MOST = 800;

export function check({ files: [file] }) {
  return file.lines.length > MOST ? [{ message: `has ${file.lines.length} lines, and the most is ${MOST}` }] : [];
}
