import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { StepRecord } from '../../dist/adapters/machine/step-record.js';
import { openDoors } from '../../dist/adapters/open-doors.js';
import { version } from '../../dist/adapters/own-files/package.js';
import { findProgram } from '../../dist/adapters/processes/find-program.js';
import { Lifetime } from '../../dist/adapters/processes/lifetime.js';
import { Keys } from '../../dist/app/keys.js';
import { run } from '../../dist/app/run.js';
import type { Doors } from '../../dist/app/run.js';
import { runtimeNow } from '../../dist/runtime.js';
import { append, git, GIT_ENV, inTemp, lawcheck, newRepository } from '../acceptance/helpers.ts';

const KEY = 'key-of-the-first-run-123456';

// A law whose one script rule prints the text it reports, so that a key in it reaches both outputs.
const law = (word: string) => ({
  '.lawcheck/law.yaml': `lawcheck: 0.1.0\nrules:\n  no-${word}:\n    why: The word ${word} is not used here.\ntypes:\n  code:\n    about: The code.\n    paths: ["src/**"]\n    rules: [no-${word}]\n`,
  [`.lawcheck/rules/no-${word}.mjs`]: `export function check({ files: [file] }) {\n  return file.lines.flatMap((text, index) => {\n    if (!text.includes('${word}')) return [];\n    console.log('found ' + text);\n    return [{ line: index + 1, message: 'holds ' + text }];\n  });\n}\n`,
  'src/a.ts': 'export const a = 1;\n',
});

interface Inside {
  code: number;
  stdout: string;
  printed: string[];
}

async function inside(cwd: string, argv: string[], env: NodeJS.ProcessEnv, own: Partial<Doors> = {}): Promise<Inside> {
  const keys = new Keys(env);
  const lifetime = new Lifetime(env);
  const printed: string[] = [];
  const { doors } = openDoors({ env, record: new StepRecord(), lifetime, print: (lines) => void printed.push(keys.hide(lines)) });
  try {
    const result = await run(argv, { cwd, doors: { ...doors, ...own }, keys, runtime: runtimeNow(), version, programAt: (name) => findProgram(name, env) });
    return { ...result, printed };
  } finally {
    lifetime.endAll();
  }
}

test('test 1585: the composition takes its doors from its caller and answers for two repositories in one process as the program does for each, with the keys, the law and the findings of one run unknown to the next', async () => {
  await inTemp(async (dir) => {
    const first = newRepository(join(dir, 'first'), law('foo'));
    const second = newRepository(join(dir, 'second'), law('bar'));
    append(first, 'src/a.ts', `export const foo = '${KEY}';\n`);
    append(second, 'src/a.ts', `export const bar = '${KEY}';\n`);
    const command = ['check', '--base', 'main', '--json'];
    const withKey = { LAWCHECK_REVIEWER_KEY: KEY };
    const ends = [await inside(first, command, { ...GIT_ENV, ...withKey }), await inside(second, command, GIT_ENV), await inside(first, command, { ...GIT_ENV, ...withKey })];
    const started = [await lawcheck(first, command, withKey, { expect: { stderr: /^found / } }), await lawcheck(second, command, {}, { expect: { stderr: /^found / } })];
    const asStarted = started.map(({ code, stdout, stderr }) => ({ code, stdout, printed: [stderr.replace(/\n$/, '')] }));
    assert.deepEqual(ends, [asStarted[0], asStarted[1], asStarted[0]]);
    assert.deepEqual(ends.map(({ code, printed }) => ({ code, printed })), [
      { code: 1, printed: ["found export const foo = '[key]';"] },
      { code: 1, printed: [`found export const bar = '${KEY}';`] },
      { code: 1, printed: ["found export const foo = '[key]';"] },
    ]);
    assert.deepEqual(ends.map(({ stdout }) => [stdout.includes('no-foo'), stdout.includes('no-bar'), stdout.includes(KEY)]), [
      [true, false, false],
      [false, true, true],
      [true, false, false],
    ]);
    const page = await inside(first, ['docs', 'law'], GIT_ENV, { ownFiles: { docText: (file) => (file === 'topics.json' ? '[{ "id": "law", "title": "The law", "section": "Start" }]' : `# ${file} of the caller\n`) } });
    assert.deepEqual(page, { code: 0, stdout: '# law.md of the caller\n', printed: [] });
    assert.equal(git(first, 'status', '--porcelain'), ' M src/a.ts\n');
  });
});
