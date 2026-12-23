const MOST = 400;

export function check({ files: [file] }) {
  if (file.lines.length <= MOST) return [];
  return [{ amount: file.lines.length, message: `has {amount} lines, and the most is ${MOST}; move one of its jobs into a module of its own` }];
}
