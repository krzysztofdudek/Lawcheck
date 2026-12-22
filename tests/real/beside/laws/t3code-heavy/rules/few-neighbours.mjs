const MOST = 30;

export async function check({ files: [file] }) {
  const { uses } = await file.uses();
  const reached = new Set((uses ?? []).filter((use) => use.kind === 'file').map((use) => use.file));
  return reached.size > MOST ? [{ message: `uses ${reached.size} other files, and the most is ${MOST}` }] : [];
}
