import type { Files } from './old-findings-shared.ts';

// Each rule finds the names of the text that the catalogue of the work tree lacks. The change takes a name out of the catalogue, so the text of the base would hold the finding too when it is judged with the catalogue of today.
export const CATALOGUE = { 'src/names.json': '["one", "two"]\n', 'src/names.mjs': 'export default ["one", "two"];\n' };
const catalogued = (load: string, top = ''): string =>
  `${top}export async function check({ files: [file] }) {\n  if (!file.path.endsWith('a.ts')) return [];\n  const known = ${load};\n  return file.lines.filter((name) => name !== '' && !known.includes(name)).map((name) => ({ message: 'uses ' + name }));\n}\n`;
const text = "readFileSync('src/names.json', 'utf8')";
const HELPER = '.lawcheck/rules/lib/names.mjs';
const PACKAGE = 'node_modules/reads-files/';

// What the rule does, its text, and how the note says that it reads.
export const readers: [string, string, string, Files?][] = [
  ['imports node:fs', '.lawcheck/rules/no-foo.mjs uses node:fs', catalogued(`JSON.parse(${text})`, "import { readFileSync } from 'node:fs';\n")],
  ['imports fs/promises in the call', '.lawcheck/rules/no-foo.mjs uses node:fs/promises', catalogued("JSON.parse(await (await import('f' + 's/promises')).readFile('src/names.json', 'utf8'))")],
  ['takes fs from process.getBuiltinModule', '.lawcheck/rules/no-foo.mjs uses node:fs', catalogued(`JSON.parse(process.getBuiltinModule('fs').${text})`)],
  ['takes getBuiltinModule from node:process', '.lawcheck/rules/no-foo.mjs uses node:fs', catalogued(`JSON.parse(getBuiltinModule('fs').${text})`, "import { getBuiltinModule } from 'node:process';\n")],
  ['takes fs from createRequire', '.lawcheck/rules/no-foo.mjs uses node:module', catalogued(`JSON.parse(require('fs').${text})`, "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\n")],
  ['requires the file itself', '.lawcheck/rules/no-foo.mjs uses node:module', catalogued("require('../../src/names.json')", "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\n")],
  ['imports a module of the work tree', '.lawcheck/rules/no-foo.mjs uses src/names.mjs', catalogued('names', "import names from '../../src/names.mjs';\n")],
  ['imports a JSON file of the work tree', '.lawcheck/rules/no-foo.mjs uses src/names.json', catalogued('names', "import names from '../../src/names.json' with { type: 'json' };\n")],
  ['uses a helper that reads', '.lawcheck/rules/lib/names.mjs uses node:fs', catalogued('names()', "import { names } from './lib/names.mjs';\n"), { [HELPER]: `import { readFileSync } from 'node:fs';\nexport const names = () => JSON.parse(${text});\n` }],
  ['uses a package that reads', 'the package reads-files uses node:fs', catalogued('names()', "import names from 'reads-files';\n"), { [`${PACKAGE}package.json`]: '{ "name": "reads-files", "main": "index.js" }\n', [`${PACKAGE}index.js`]: `module.exports = () => JSON.parse(require('fs').${text});\n` }],
  ['uses a package that calls the loaders of Node itself', 'the package reads-files uses src/names.json', catalogued('names()', "import names from 'reads-files';\n"), { [`${PACKAGE}package.json`]: '{ "name": "reads-files", "main": "index.js" }\n', [`${PACKAGE}index.js`]: "module.exports = () => {\n  const read = { exports: null };\n  require.extensions['.json'](read, process.cwd() + '/src/names.json');\n  return read.exports;\n};\n" }],
  ['asks for the file by an import that may fail', '.lawcheck/rules/no-foo.mjs uses src/gone.mjs', "export async function check({ files: [file] }) {\n  if (!file.path.endsWith('a.ts')) return [];\n  const there = await import('../../src/gone.mjs').then(() => true, () => false);\n  return there ? [] : [{ message: 'uses two' }];\n}\n", { 'src/gone.mjs': 'export {};\n' }],
];
