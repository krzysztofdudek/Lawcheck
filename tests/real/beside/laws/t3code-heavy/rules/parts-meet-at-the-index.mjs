export async function check({ files: [file] }) {
  const own = file.path.split('/').slice(0, 2).join('/');
  const { uses } = await file.uses();
  return (uses ?? [])
    .filter((use) => use.kind === 'file' && use.file.startsWith('packages/') && !use.file.startsWith(`${own}/`) && use.file.split('/').length > 5)
    .map((use) => ({ line: use.line, message: `reaches ${use.file}, deep inside another package` }));
}
