const TEST = /\.test\.tsx?$|\/(?:testkit|testUtils|testing)\//;

export async function check({ files: [file] }) {
  if (TEST.test(file.path)) return [];
  const { uses } = await file.uses();
  return (uses ?? []).filter((use) => use.kind === 'file' && TEST.test(use.file)).map((use) => ({ line: use.line, message: `uses the test code ${use.file}` }));
}
