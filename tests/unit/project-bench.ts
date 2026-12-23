import { git, inTemp, newRepository } from '../acceptance/helpers.ts';
import { lawOf, typeOf } from '../acceptance/old-findings-shared.ts';
import type { Files } from '../acceptance/old-findings-shared.ts';

export const CHECK = ['check', '--base', 'main'];
export const PROJECT = '    scope: project\n';
export const law = (more = '') => lawOf({ whole: PROJECT }, `${typeOf('code', 'src/**', [])}${more}`);
export const rule = (body: string) => `export async function check({ files, repo }) {\n${body}\n}\n`;
export const FILES: Files = { [`.lawcheck/law.yaml`]: law(), 'src/a.ts': "import './b.js';\n", 'src/b.ts': 'b\n', 'other/c.ts': "import '../src/a.js';\n", 'pic.png': 'P\0\n' };

export async function onRepository(files: Files, body: (repo: string) => Promise<void>): Promise<void> {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, files);
    git(repo, 'checkout', '-q', '-b', 'work');
    await body(repo);
  });
}
