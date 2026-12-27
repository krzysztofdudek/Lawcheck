// Where readers get the page of Lawcheck. The host keeps its files at its root and serves the page a second time under PATH, which chrisdudek.com passes on to its own readers, so every address in the page starts with it.
export const HOST = 'https://lawcheck.dev/';
export const PATH = '/toolbox/lawcheck';
export const HOME = HOST;
// The documentation is built once more under this path, which chrisdudek.com passes on the same way.
export const DOCS_PATH = `${PATH}/docs`;
