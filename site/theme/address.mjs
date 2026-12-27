// Where readers get the page of Lawcheck. HOST keeps the files at its root and serves the page under PATH, which chrisdudek.com passes on to its own readers, so every address in the page starts with it.
export const HOST = 'https://lawcheck.dev/';
export const PATH = '/toolbox/lawcheck';
export const HOME = `https://chrisdudek.com${PATH}`;
// The documentation lies under this path, which chrisdudek.com passes on the same way.
export const DOCS_PATH = `${PATH}/docs`;
// Its first page. chrisdudek.com serves it without a slash at the end; every other page is a file below it.
export const DOCS_HOME = `${HOME}/docs`;

// No reader is to see the name of the host that only carries the files. The tags are taken out too, since a highlighted block of code splits a name into spans.
export function oldNameProblems(text, where) {
  const named = [text, text.replace(/<[^>]+>/g, '')].some((shown) => /lawcheck\.dev/i.test(shown));
  return named ? [`${where} names lawcheck.dev, which no reader is to see`] : [];
}
