export async function check({ files: [file] }) {
  const { uses } = await file.uses();
  return (uses ?? []).filter((use) => use.kind === 'none').map((use) => ({ line: use.line, message: `imports ${use.what}, which is not there` }));
}
