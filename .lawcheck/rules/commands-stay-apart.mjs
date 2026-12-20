const HOME = /^src\/commands\/([^/]+)\//;

export async function check({ files: [file] }) {
  const own = HOME.exec(file.path)?.[1];
  const { uses, absent } = await file.uses();
  if (uses === null) throw new Error(`the uses of ${file.path} are absent (${absent}), so this rule cannot judge it`);
  return uses.flatMap(({ kind, line, file: target }) => {
    const other = kind === 'file' ? HOME.exec(target)?.[1] : undefined;
    if (other === undefined || other === own) return [];
    return [{ line, message: `uses ${target} of the command ${other}; move what both commands need into src/steps/` }];
  });
}
