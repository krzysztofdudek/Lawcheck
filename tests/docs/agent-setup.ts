import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { CLI, git, GIT_ENV, inTemp, lawcheck, newRepository, read, write } from '../acceptance/helpers.ts';
import { SCENARIO, shows } from '../contract/docs-blocks.ts';
import type { Claims, Page } from '../contract/docs-blocks.ts';

export const claims: Claims = {
  'block 1 under "5. Measure the uses between types"': SCENARIO,
  'block 2 under "5. Measure the uses between types"': SCENARIO,
  'block 1 under "8. Write the rules"': SCENARIO,
  'block 2 under "8. Write the rules"': SCENARIO,
  'block 3 under "8. Write the rules"': SCENARIO,
  'block 1 under "Measure a law that is not in force"': SCENARIO,
  'block 2 under "Measure a law that is not in force"': SCENARIO,
  'block 1 under "Prove each restriction bites"': SCENARIO,
  'block 2 under "Prove each restriction bites"': SCENARIO,
};

export const FILES: Record<string, string> = {
  'src/api/orders.ts': "import { price } from '../core/price';\nimport { find } from '../db/orders';\n\nexport const order = price + find;\n",
  'src/api/refunds.ts': "import { price } from '../core/price';\n\nexport const refund = -price;\n",
  'src/core/price.ts': '// A price never goes to console.log: the handlers print it.\nexport const price = 100;\n',
  'src/core/report.ts': "import { order } from '../api/orders';\n\nexport const report = order;\nconsole.log(report);\n",
  'src/db/orders.ts': "import { price } from '../core/price';\n\nexport const find = price;\n",
};

const PROBE = "import { order } from '../api/orders';\n\nexport const probe = order;\n";

const withoutLists = (law: string): string => law.replace(/\n +may_use: \[[^\]]*\]/g, '');

function shell(line: string, dir: string, cwd: string, variables: Record<string, string>): { code: number | null; stdout: string; stderr: string } {
  const bin = join(dir, 'bin');
  mkdirSync(bin, { recursive: true });
  write(bin, 'lawcheck', `#!/bin/sh\nexec "${process.execPath}" "${CLI}" "$@"\n`);
  chmodSync(join(bin, 'lawcheck'), 0o755);
  assert.ok(line.startsWith('$ ') && !line.includes('\n'), 'the block is one shell command');
  // A script file outside the repository, as the scenario of docs/ci.md runs its job: the line is a pipeline of the shell, not one start of Lawcheck.
  write(dir, 'line.sh', line.slice(2) + '\n');
  const run = spawnSync('sh', [join(dir, 'line.sh')], { cwd, env: { ...GIT_ENV, ...variables, PATH: `${bin}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH}` }, encoding: 'utf8' });
  return { code: run.status, stdout: run.stdout, stderr: run.stderr };
}

const without = (law: string, type: string): string => law.replace(new RegExp(`\\n  ${type}:\\n(?:    .*\\n)*`), '\n');

async function measured(page: Page, dir: string, repo: string, keep: string): Promise<void> {
  const candidate = page.text('block 1 under "5. Measure the uses between types"') + '\n';
  const line = page.text('block 2 under "Measure a law that is not in force"');
  const inForce = withoutLists(candidate).replace('\nrequired: ["**", "!.lawcheck/**"]\n', '\nrequired: ["src/**"]\n');
  assert.notEqual(inForce, withoutLists(candidate), 'the candidate asks a type for every file');
  write(repo, '.lawcheck/law.yaml', inForce);
  write(keep, 'uses.mjs', page.text('block 1 under "Measure a law that is not in force"') + '\n');
  write(keep, 'candidate/law.yaml', candidate);
  const table = shell(line, dir, dir, { KEEP: keep, ROOT: repo });
  assert.deepEqual([table.code, table.stdout, table.stderr], [0, page.text('block 2 under "5. Measure the uses between types"') + '\n', '']);
  write(keep, 'candidate/law.yaml', 'lawcheck: 0.1.0\n\ntypes:\n  api:\n    paths: ["src/api/**"]\n    may_use: [nothing]\n');
  const broken = shell(line, dir, dir, { KEEP: keep, ROOT: repo });
  assert.match(broken.stdout, /^law-invalid  .*candidate\/law\.yaml:/m);
  assert.equal(read(repo, '.lawcheck/law.yaml'), inForce, 'no measurement touches the law in force');
}

async function rules(page: Page, dir: string, repo: string, keep: string): Promise<void> {
  const line = page.text('block 2 under "8. Write the rules"');
  const id = /\$KEEP\/([a-z-]+)\.mjs/.exec(line)?.[1];
  write(keep, `${id}.mjs`, page.text('block 1 under "8. Write the rules"') + '\n');
  assert.match(read(repo, 'src/core/price.ts'), /^\/\/ .*console\.log/, 'the comment names the call the rule looks for');
  const tried = shell(line, dir, repo, { KEEP: keep });
  assert.equal(tried.code, 1);
  assert.match(tried.stdout, / {2}1 finding in 1 of 2 files\n/, 'the rule reads the tree: the call is a finding and the comment is not');
  shows(tried.stdout, page.text('block 3 under "8. Write the rules"'));
  write(keep, 'candidate/law.yaml', read(repo, '.lawcheck/law.yaml'));
  write(keep, 'candidate/rules/lib/found.mjs', "export const found = [{ message: 'helped' }];\n");
  write(keep, 'helped.mjs', "import { found } from './lib/found.mjs';\n\nexport const check = () => found;\n");
  const helped = await lawcheck(repo, ['try', '--rule-file', join(keep, 'helped.mjs'), '--types', 'db', '--law', join(keep, 'candidate')]);
  assert.match(helped.stdout, /^src\/db\/orders\.ts  error\[helped\]  helped$/m, 'a rule on trial finds its helper in the folder of the candidate');
  assert.ok(!existsSync(join(repo, '.lawcheck/rules')), 'the trial leaves nothing in the repository');
}

async function probes(page: Page, dir: string, repo: string, keep: string): Promise<void> {
  const law = read(repo, '.lawcheck/law.yaml');
  git(dir, 'clone', '-q', repo, join(keep, 'copy'));
  const copy = join(keep, 'copy');
  const line = page.text('block 1 under "Prove each restriction bites"');
  const probe = / lawcheck check (\S+) --law /.exec(line)?.[1];
  assert.ok(probe, 'the probe is checked by its path');
  write(copy, probe, PROBE);
  const bitten = shell(line, dir, repo, { KEEP: keep, ROOT: repo });
  assert.equal(bitten.code, 1);
  shows(bitten.stdout, page.text('block 2 under "Prove each restriction bites"'));

  // An advisory rule is proved by its finding, though the check passes.
  write(repo, '.lawcheck/rules/no-console.mjs', `${page.text('block 1 under "8. Write the rules"')}\n`);
  write(repo, '.lawcheck/law.yaml', law.replace('\ntypes:\n', '\nrules:\n  no-console:\n    why: Only the handlers write to the terminal.\n    status: advisory\n\ntypes:\n').replace('may_use: [core, api]', 'may_use: [core, api]\n    rules: [no-console]'));
  write(copy, probe.replace('db', 'core'), 'console.log(1);\n');
  const warned = await lawcheck(copy, ['check', probe.replace('db', 'core'), '--law', join(repo, '.lawcheck')]);
  assert.equal(warned.code, 0, warned.stdout);
  assert.match(warned.stdout, /^src\/core\/lawcheck-probe\.ts:1  warning\[no-console\]/m);
}

// The page says how a rule about the whole project is tried and proved, without a block of its own.
async function wholeProject(repo: string, keep: string): Promise<void> {
  const copy = join(keep, 'copy');
  write(keep, 'key-files.mjs', "export const check = ({ files }) => (files.some((file) => file.path === 'README.md') ? [] : [{ message: 'README.md is missing' }]);\n");
  const tried = await lawcheck(repo, ['try', '--rule-file', join(keep, 'key-files.mjs'), '--project']);
  assert.equal(tried.code, 0, tried.stdout);
  write(repo, '.lawcheck/rules/key-files.mjs', read(keep, 'key-files.mjs'));
  write(repo, '.lawcheck/law.yaml', read(repo, '.lawcheck/law.yaml').replace('\nrules:\n', '\nrules:\n  key-files:\n    why: The package ships it.\n    scope: project\n'));
  rmSync(join(copy, 'README.md'));
  const broken = await lawcheck(copy, ['try', 'key-files', '--law', join(repo, '.lawcheck')]);
  assert.equal(broken.code, 1);
  assert.match(broken.stdout, /error\[key-files\]  README\.md is missing/);
}

// Step 6 gives the lists of the example in one sentence, in the order of the types.
function lawOfStep6(markdown: string, candidate: string): string {
  const said = /In the example repository, `required` is `(\[[^`]*\])`, and the lists are ([^\n]*)\./.exec(markdown);
  assert.ok(said, 'step 6 gives the required and the lists of the example');
  const lists = [...said[2]!.matchAll(/`\[([^`]*)\]`/g)].map((match) => match[1]!);
  const law = candidate.replace(/^required: .*$/m, `required: ${said[1]}`).replace(/may_use: \[([^\]]*)\]/g, (_, id: string) => {
    const list = lists.shift();
    assert.equal(list?.split(', ')[0], id, `the list of ${id} names the type itself first`);
    return `may_use: [${list}]`;
  });
  assert.deepEqual(lists, [], 'each list of step 6 belongs to a type of the candidate');
  return law;
}

export async function scenario(page: Page): Promise<void> {
  const markdown = readFileSync(new URL('../../docs/agent-setup.md', import.meta.url), 'utf8');
  const intro = markdown.split('\n## ')[0]!;
  assert.ok(intro.includes('To redesign the code, use [Drawing Board](https://github.com/krzysztofdudek/DrawingBoard)'), 'the page sends a redesign to the skill that does it');
  const candidate = page.text('block 1 under "5. Measure the uses between types"') + '\n';
  const law = lawOfStep6(markdown, candidate);
  assert.notEqual(without(law, 'law-code'), law, 'the law of the example has the type of its own rules');
  await inTemp(async (dir) => {
    const repo = newRepository(dir, FILES);
    const keep = join(dir, 'keep');
    assert.equal((await lawcheck(repo, ['init'])).code, 0);
    await measured(page, dir, repo, keep);
    write(repo, '.lawcheck/law.yaml', law);
    const full = await lawcheck(repo, ['check', '--full', '--base', 'HEAD', '--json']);
    const findings = (JSON.parse(full.stdout) as { findings: { code: string }[] }).findings;
    assert.deepEqual([full.code, findings.filter((f) => f.code === 'forbidden-use')], [0, []], 'the lists of step 6 hold today');
    await rules(page, dir, repo, keep);
    await probes(page, dir, repo, keep);
    await wholeProject(repo, keep);
  });
}
