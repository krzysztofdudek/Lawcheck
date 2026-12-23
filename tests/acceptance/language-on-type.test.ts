import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Stop } from '../../dist/core/report/errors.js';
import { slowMessage } from '../../dist/core/rule-answers/outcome-error.js';
import { Faults, STEP } from '../../dist/steps/running/portion/faults.js';
import { lawChangeLine } from '../../dist/core/law/difference.js';
import { LANGUAGES } from '../../dist/core/law/languages.js';
import { check, findingLines, git, lawcheck } from './helpers.ts';
import { lines, onBranch, put, rulePath } from './old-findings-shared.ts';
import type { Files } from './old-findings-shared.ts';

const LAW_PATH = '.lawcheck/law.yaml';
const SHEBANG = '#!/usr/bin/env python3\n';

const lawWith = (types: string, rules = '') => `lawcheck: 0.1.0\n${rules}types:\n${types}`;
const toolType = (language: string, more = '') => [
  '  tool:',
  '    about: The scripts people start by hand.',
  '    paths: ["tools/**"]',
  `    content: "^#!.*python"`,
  `    language: ${language}`,
  '    may_use: [tool]',
  '',
].join('\n') + more;
const LIB = '  lib:\n    paths: ["lib/**"]\n';

const TOOLS: Files = {
  [LAW_PATH]: lawWith(toolType('python') + LIB),
  'lib/db.py': 'x = 1\n',
  'tools/deploy': SHEBANG,
  'tools/README.md': '#!/usr/bin/env python3\n',
  'tools/notes': 'import nothing\n',
};

const FORBIDDEN = 'tools/deploy:2  error[forbidden-use]  tool may not use lib (lib/db.py); its may_use is [tool]';

test('test 2328: a script with no ending in a type that names python gets a forbidden-use, a name that has a language or a text the type does not take stays as it was, and without the key the file is not read', async () => {
  await onBranch(TOOLS, async (repo) => {
    put(repo, { 'tools/deploy': `${SHEBANG}from lib import db\n`, 'tools/README.md': `${SHEBANG}from lib import db\n`, 'tools/notes': 'from lib import db\n' });
    const run = await check(repo);
    assert.deepEqual(findingLines(run.stdout), [FORBIDDEN]);
    assert.equal(run.code, 1);
    put(repo, { [LAW_PATH]: lawWith(toolType('python').replace('    language: python\n', '') + LIB) });
    const without = await check(repo, '--base', 'main', '--full');
    assert.match(without.stdout, /warning\[uses-not-read\]  1 file of type tool is not read for uses: 1 no extension/);
    assert.doesNotMatch(without.stdout, /forbidden-use/);
  });
});

test('test 2329: a subtype takes the language of the nearest type above and may name its own', async () => {
  const below = '    types:\n      plain:\n        paths: ["tools/plain/**"]\n      ruby:\n        paths: ["tools/ruby/**"]\n        language: ruby\n';
  await onBranch({ [LAW_PATH]: lawWith(toolType('python', below).replace(`    content: "^#!.*python"\n`, '') + LIB) }, async (repo) => {
    put(repo, { 'tools/plain/run': 'x = 1\n', 'tools/ruby/run': 'x = 1\n' });
    const inherited = await lawcheck(repo, ['explain', 'tools/plain/run']);
    assert.match(inherited.stdout, /^  uses:  read as python, the language of the type tool$/m);
    const own = await lawcheck(repo, ['explain', 'tools/ruby/run']);
    assert.match(own.stdout, /^  uses:  read as ruby, the language of the type ruby$/m);
    const type = await lawcheck(repo, ['explain', '--type', 'plain']);
    assert.match(type.stdout, /^  language:  python, from tool$/m);
    assert.equal(JSON.parse((await lawcheck(repo, ['explain', '--type', 'plain', '--json'])).stdout).language, 'python');
    assert.equal(JSON.parse((await lawcheck(repo, ['explain', '--type', 'ruby', '--json'])).stdout).language, 'ruby');
  });
});

test('test 2312: explain says how such a file is read, for a file that exists and one that does not, and a name that shows its language says it alone', async () => {
  await onBranch(TOOLS, async (repo) => {
    const run = await lawcheck(repo, ['explain', 'tools/deploy']);
    assert.equal(run.stdout, lines(
      'tools/deploy',
      '  type:  tool  (tool)  The scripts people start by hand.',
      '  matched:  tool by "tools/**" and content "^#!.*python"',
      '  may use:  tool',
      '  uses:  read as python, the language of the type tool',
      '  rules:  none',
      '  waivers:  none',
    ));
    assert.deepEqual(JSON.parse((await lawcheck(repo, ['explain', 'tools/deploy', '--json'])).stdout).uses, { read: true, language: 'python' });
    put(repo, { 'tools/run.rb': '#!/usr/bin/env python3\n' });
    assert.match((await lawcheck(repo, ['explain', 'tools/run.rb'])).stdout, /^  uses:  read as ruby$/m);
    assert.match((await lawcheck(repo, ['explain', 'tools/README.md'])).stdout, /^  uses:  not read: Lawcheck has no reader for this file$/m);
    put(repo, { [LAW_PATH]: lawWith(toolType('python').replace(`    content: "^#!.*python"\n`, '') + LIB) });
    assert.match((await lawcheck(repo, ['explain', 'tools/new'])).stdout, /^  uses:  read as python, the language of the type tool$/m);
  });
});

test('test 2313: a language that no reader has is law-invalid with a hint and the list, which is the one of the page', async () => {
  await onBranch(TOOLS, async (repo) => {
    put(repo, { [LAW_PATH]: lawWith(toolType('pyton') + LIB) });
    const run = await check(repo);
    assert.equal(run.code, 2);
    assert.ok(run.stdout.includes(`.lawcheck/law.yaml:7  error[law-invalid]  'language' of type 'tool' is 'pyton' (did you mean 'python'?); it takes ${LANGUAGES.join(', ')}\n`), run.stdout);
    const listed = [...(await lawcheck(repo, ['docs', 'languages'])).stdout.split('## The languages whose uses are read')[1]!.split('\n## ')[0]!.matchAll(/^\| `([a-z]+)` \| /gm)].map((m) => m[1]!);
    assert.deepEqual(listed, LANGUAGES);
  });
});

test('test 2314: explain --tree reads the law for such a file alone, and stops on a broken law there, while the tree of another file is printed all the same', async () => {
  await onBranch(TOOLS, async (repo) => {
    put(repo, { 'tools/deploy': `${SHEBANG}x = 1\n` });
    assert.match((await lawcheck(repo, ['explain', '--tree', 'tools/deploy'])).stdout, /^tools\/deploy  python  /);
    put(repo, { [LAW_PATH]: 'lawcheck: [\n', 'tools/run.py': 'x = 1\n' });
    const named = await lawcheck(repo, ['explain', '--tree', 'tools/run.py']);
    assert.equal(named.code, 0, named.stdout);
    const notes = await lawcheck(repo, ['explain', '--tree', 'tools/README.md']);
    assert.equal(notes.code, 0, notes.stdout);
    const broken = await lawcheck(repo, ['explain', '--tree', 'tools/deploy']);
    assert.equal(broken.code, 2);
    assert.match(broken.stdout, /law-invalid/);
  });
});

const rubyOrPython = (language: string) => lawWith([
  '  tool:', '    paths: ["tools/**"]', `    language: ${language}`, '    may_use: [tool]',
  '  app:', '    paths: ["app/**"]', '    may_use: [app]', '',
].join('\n'));

test('test 2315: when the language of a type changes, the note names it and neither the reader cache nor the run before answers for the new reading', async () => {
  await onBranch({ [LAW_PATH]: rubyOrPython('ruby'), 'tools/deployer': 'class Deployer\nend\n', 'app/main.rb': 'x = 1\n' }, async (repo) => {
    put(repo, { 'app/main.rb': 'Deployer.new\n' });
    const first = await check(repo);
    assert.match(first.stdout, /forbidden-use\]  app may not use tool \(tools\/deployer\)/);
    put(repo, { [LAW_PATH]: rubyOrPython('python') });
    const second = await check(repo);
    assert.match(second.stdout, /^note: this change edits the law that judges it: changes the language of the type tool$/m);
    assert.doesNotMatch(second.stdout, /forbidden-use/);
    put(repo, { [LAW_PATH]: rubyOrPython('ruby') });
    assert.equal((await check(repo)).stdout, first.stdout);
  });
});

const TREE_RULE = `export async function check({ files }) {
  const findings = [];
  for (const file of files) {
    const tree = await file.tree();
    const { uses } = await file.uses();
    findings.push({ file: file.path, message: \`read as \${tree.language}, \${uses.length} uses\` });
  }
  return findings;
}
`;
const PROJECT_RULE = `export async function check({ files }) {
  const findings = [];
  for (const file of files.filter((one) => one.type === 'tool')) {
    const tree = await file.tree();
    if (file.path.endsWith('0')) findings.push({ file: file.path, message: \`the project reads \${tree.language}\` });
  }
  return findings;
}
`;
const MANY: Files = Object.fromEntries(Array.from({ length: 24 }, (_, at) => [`tools/run${String(at).padStart(2, '0')}`, `${SHEBANG}from lib import db\n`]));

test('test 2316: a rule gets the tree and the uses of such files, one and many at a time, so do a rule about the whole project and try', async () => {
  const rules = 'rules:\n  trees:\n    why: a\n  whole:\n    why: b\n    scope: project\n';
  const law = lawWith(toolType('python').replace('    may_use: [tool]\n', '    rules: [trees]\n') + LIB, rules);
  await onBranch({ [LAW_PATH]: law, 'lib/db.py': 'x = 1\n', [rulePath('trees')]: TREE_RULE, [rulePath('whole')]: PROJECT_RULE }, async (repo) => {
    put(repo, MANY);
    const run = await check(repo, '--base', 'main', '--json');
    assert.equal(run.code, 1);
    const found = JSON.parse(run.stdout).findings.map((f: { file: string; code: string; message: string }) => `${f.file} ${f.code} ${f.message}`);
    for (const path of Object.keys(MANY)) assert.ok(found.includes(`${path} trees read as python, 2 uses`), run.stdout);
    assert.ok(found.includes('tools/run10 whole the project reads python'), run.stdout);
    const tried = await lawcheck(repo, ['try', 'trees', 'tools/run00']);
    assert.ok(tried.stdout.includes('tools/run00  error[trees]  read as python, 2 uses'), tried.stdout);
    const project = await lawcheck(repo, ['try', 'whole']);
    assert.ok(project.stdout.includes('tools/run20  error[whole]  the project reads python'), project.stdout);
  });
});

test('test 2317: a forbidden use that such a file had at the base is old, so a change to the file is not blocked by it', async () => {
  await onBranch({ ...TOOLS, 'tools/deploy': `${SHEBANG}from lib import db\n` }, async (repo) => {
    put(repo, { 'tools/deploy': `${SHEBANG}from lib import db\nx = 1\n` });
    const run = await check(repo);
    assert.equal(run.stdout, 'lawcheck: PASS  1 changed file (against main), 1 finding in debt, 1 unresolved use\n');
  });
});

const TARGETS: Files = {
  [LAW_PATH]: lawWith([
    '  inc:', '    paths: ["inc/**"]', '    language: cpp',
    '  named:', '    paths: ["named/**"]', '    language: ruby',
    '  plain:', '    paths: ["plain/**"]', '    language: python',
    '  app:', '    paths: ["app/**"]', '    may_use: [app]', '',
  ].join('\n')),
  'inc/vec': 'int x;\n',
  'named/deployer': 'class Deployer\nend\n',
  'plain/helper': 'x = 1\n',
};

test('test 2318: a use of such a file is found where its language names the file whole or by a declared name, and stays unresolved where the language adds an ending', async () => {
  await onBranch(TARGETS, async (repo) => {
    put(repo, {
      'app/a.c': '#include "../inc/vec"\n',
      'app/b.rb': 'Deployer.new\n',
      'app/c.rb': 'require_relative "../named/deployer"\n',
      'app/d.py': 'import plain.helper\n',
      'app/e.js': "import '../plain/helper';\n",
    });
    const report = JSON.parse((await check(repo, '--base', 'main', '--json')).stdout);
    assert.deepEqual(report.findings.map((f: { file: string; code: string }) => [f.file, f.code]), [['app/a.c', 'forbidden-use'], ['app/b.rb', 'forbidden-use']]);
    assert.deepEqual(report.unresolved.map((u: { file: string; reason: string }) => [u.file, u.reason]), [['app/c.rb', 'unfollowed'], ['app/d.py', 'unfollowed'], ['app/e.js', 'unfollowed']]);
  });
});

test('test 2319: doctor counts such a file among those whose uses are read', async () => {
  await onBranch(TOOLS, async (repo) => {
    const run = await lawcheck(repo, ['doctor']);
    assert.match(run.stdout, /uses are read in 1 file: python 1;/);
    assert.match(run.stdout, /2 of 2 code files have a type/);
  });
});

const nextsOf = (messages: string[], step: typeof STEP.rules | typeof STEP.companions = STEP.rules): (string | undefined)[] => {
  const faults = new Faults();
  messages.forEach((message, at) => faults.ofRule(step, `rule-${at}`, { code: 'rules-too-slow', message }));
  try {
    faults.end();
  } catch (error) {
    return (error as Stop).errors.map(({ next }) => next);
  }
  return [];
};

test('test 2320: rules that never started are not called slow, and a run with one stopped on a file keeps the line of its code', () => {
  const before = 'make the rules that ran before these take less time, or ask the user to narrow the types that list them, then run lawcheck check';
  assert.deepEqual(nextsOf([slowMessage('not started'), slowMessage('not started')]), [before, before]);
  assert.deepEqual(nextsOf([slowMessage('not finished on src/a.ts'), slowMessage('not started')]), [undefined, undefined]);
  assert.deepEqual(nextsOf([slowMessage('not started')], STEP.companions), [before]);
});

test('test 2321: the law takes each id of the list, and a file of such a type has a tree of that language', async () => {
  const types = LANGUAGES.map((id) => `  ${id}:\n    paths: ["${id}/**"]\n    language: ${id}\n    rules: [trees]\n`).join('');
  await onBranch({ [LAW_PATH]: lawWith(types, 'rules:\n  trees:\n    why: a\n'), [rulePath('trees')]: TREE_RULE }, async (repo) => {
    put(repo, Object.fromEntries(LANGUAGES.map((id) => [`${id}/run`, '\n'])));
    const { findings } = JSON.parse((await check(repo, '--base', 'main', '--json')).stdout);
    const read = findings.map((f: { file: string; message: string }) => `${f.file} ${f.message}`);
    assert.deepEqual(read.sort(), LANGUAGES.map((id) => `${id}/run read as ${id}, 0 uses`).sort());
  });
});

test('test 2322: a word of up to three letters gets the list and no hint, because the nearest id means another language', async () => {
  await onBranch(TOOLS, async (repo) => {
    for (const word of ['py', 'js', 'c++']) {
      put(repo, { [LAW_PATH]: lawWith(toolType(word) + LIB) });
      const run = await check(repo);
      assert.ok(run.stdout.includes(`'language' of type 'tool' is '${word}'; it takes ${LANGUAGES.join(', ')}\n`), run.stdout);
    }
  });
});

test('test 2323: a dot in a folder or at the start of a name is no ending, a name with any other ending is not read, and a name a reader knows keeps its language', async () => {
  // In a folder of its own, since deploy and DEPLOY are one file where the file system tells no case apart.
  const paths = { read: ['tools.d/deploy', 'tools.d/.deploy', 'tools.d/capitals/DEPLOY'], not: ['tools.d/deploy.1', 'tools.d/deploy.service', 'tools.d/deploy.'] };
  const law = lawWith('  tool:\n    paths: ["tools.d/**"]\n    language: python\n    may_use: [tool]\n' + LIB);
  await onBranch({ [LAW_PATH]: law, 'lib/db.py': 'x = 1\n' }, async (repo) => {
    put(repo, Object.fromEntries([...paths.read, ...paths.not, 'tools.d/Rakefile'].map((path) => [path, 'from lib import db\n'])));
    const { findings } = JSON.parse((await check(repo, '--base', 'main', '--json')).stdout);
    const by = (code: string) => findings.filter((f: { code: string }) => f.code === code);
    assert.deepEqual(by('forbidden-use').map((f: { file: string }) => f.file).sort(), [...paths.read].sort());
    assert.deepEqual(by('uses-not-read').map((f: { message: string }) => f.message), ['3 files of type tool are not read for uses: 1 ., 1 .1, 1 .service']);
    assert.match((await lawcheck(repo, ['explain', 'tools.d/Rakefile'])).stdout, /^  uses:  read as ruby$/m);
  });
});

test('test 2324: a rule reads a file of a subtype in the language of the type above, and a file the law ignores has no tree', async () => {
  const below = '    types:\n      plain:\n        paths: ["tools/plain/**"]\n        rules: [trees]\n';
  const law = lawWith(toolType('python', below).replace(`    content: "^#!.*python"\n`, ''), 'ignored: ["tools/old/**"]\nrules:\n  trees:\n    why: a\n');
  await onBranch({ [LAW_PATH]: law, [rulePath('trees')]: TREE_RULE }, async (repo) => {
    put(repo, { 'tools/plain/run': 'x = 1\n', 'tools/old/run': 'x = 1\n' });
    assert.deepEqual(findingLines((await check(repo)).stdout), ['tools/plain/run  error[trees]  read as python, 0 uses']);
    assert.match((await lawcheck(repo, ['explain', '--tree', 'tools/plain/run'])).stdout, /^tools\/plain\/run  python  /);
    assert.match((await lawcheck(repo, ['explain', '--tree', 'tools/old/run'])).stdout, /^tools\/old\/run  no tree: no-reader, /);
  });
});

test('test 2325: what a rule finds in a script that parsed neither at the base nor now is old, since both texts are read in the language of the type', async () => {
  const broken = `${SHEBANG}def (:\n`;
  const law = lawWith(toolType('python').replace('    may_use: [tool]\n', '    rules: [trees]\n'), 'rules:\n  trees:\n    why: a\n');
  await onBranch({ [LAW_PATH]: law, [rulePath('trees')]: TREE_RULE, 'tools/deploy': broken }, async (repo) => {
    put(repo, { 'tools/deploy': `${broken}x = 1\n` });
    const run = await check(repo);
    assert.equal(run.stdout, 'lawcheck: PASS  1 changed file (against main), 1 finding in debt\n');
  });
});

test('test 2326: a script that moves to a type of another language, and one read under the law of another commit, get the reading of the law that judges', async () => {
  const types = (first: string) => `  tool:\n    paths: ["tools/**"]\n    language: ${first}\n    rules: [trees]\n  gem:\n    paths: ["gems/**"]\n    language: ruby\n    rules: [trees]\n`;
  const lawOf = (first: string) => lawWith(types(first), 'rules:\n  trees:\n    why: a\n');
  const text = 'x = 1\ny = 2\nz = 3\n';
  await onBranch({ [LAW_PATH]: lawOf('python'), [rulePath('trees')]: TREE_RULE, 'tools/deploy': text }, async (repo) => {
    put(repo, { [LAW_PATH]: lawOf('javascript'), 'tools/deploy': `${text}w = 4\n` });
    assert.match((await check(repo, '--base', 'main', '--full')).stdout, /tools\/deploy  warning\[trees\]  read as javascript, 0 uses/);
    assert.match((await check(repo, '--base', 'main', '--full', '--law-from', 'main')).stdout, /tools\/deploy  warning\[trees\]  read as python, 0 uses/);
    git(repo, 'checkout', '-q', '--', '.');
    git(repo, 'rm', '-q', 'tools/deploy');
    put(repo, { 'gems/deploy': text });
    assert.deepEqual(findingLines((await check(repo)).stdout), ['gems/deploy  error[trees]  read as ruby, 0 uses']);
  });
});

test('test 2327: a changed language may loosen the law, so among more than five items the note shows it before the ones that do not', () => {
  const others = ['adds the rule a', 'adds the rule b', 'adds the rule c', 'adds the type d', 'adds the rule e'];
  assert.match(lawChangeLine([...others, 'changes the language of the type tool']), /: changes the language of the type tool; adds the type d; /);
});
