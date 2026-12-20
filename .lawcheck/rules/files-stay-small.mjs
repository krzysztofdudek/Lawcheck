const MOST = 400;

export function check({ files: [file] }) {
  if (file.lines.length <= MOST) return [];
  return [{ message: `has ${file.lines.length} lines, and the most is ${MOST}; move one of its jobs into a module of its own` }];
}
