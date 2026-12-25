// Run after npm run build, and at each release: node site/landing/record.mjs. With --ask after a change to the rule in prose, the facts it reads or a sentence it judges.
// Makes every change of edits.mjs in fresh git repositories, runs the page's tests and this checkout's lawcheck on it, and writes what they printed to record.json.
// Only --ask calls the model, at most 3 times. Without it, the model's recorded answers stay as they are.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { apply, edits, mend, prose, shop } from './edits.mjs';
import { hashOf, judgedOf, sources } from './sources.mjs';

const RECORD = join(import.meta.dirname, 'record.json');
const TOOL = join(import.meta.dirname, '..', '..', 'dist', 'cli.js');
const ask = process.argv.includes('--ask');
const today = new Date().toISOString().slice(0, 10);
const last = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : {};
const temporary = mkdtempSync(join(tmpdir(), 'lawcheck-record-'));

function put(root, file, text) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}

function program(name, text) {
  put(temporary, name, text);
  chmodSync(join(temporary, name), 0o755);
}

const env = { ...process.env, NO_COLOR: '1', PATH: [join(temporary, 'bin'), process.env.PATH].join(delimiter) };
delete env.NODE_TEST_CONTEXT;
const PERSON = ['-c', 'user.name=record', '-c', 'user.email=record@localhost'];

function repository(name, files) {
  const root = join(temporary, name);
  mkdirSync(root);
  const start = (command, args) => {
    const answer = spawnSync(command, args, { cwd: root, encoding: 'utf8', env });
    if (answer.error) throw answer.error;
    return answer;
  };
  const read = (file) => readFileSync(join(root, file), 'utf8');
  const git = (...args) => {
    const { status, stdout, stderr } = start('git', [...PERSON, '-c', 'core.hooksPath=/dev/null', ...args]);
    if (status !== 0) throw new Error(`git ${args.join(' ')}: ${stderr}`);
    return stdout.trimEnd();
  };
  const run = (command) => {
    const [name, ...args] = command.split(' ');
    const { status, stdout, stderr } = start(name, args);
    if (stderr.replace(/^lawcheck: \d+ reviewer calls? to .*$/gm, '').trim() !== '') throw new Error(`${command} wrote to standard error: ${stderr}`);
    return { command, exit: status, output: stdout.trimEnd() };
  };
  const write = (texts) => {
    for (const [file, text] of Object.entries(texts)) put(root, file, text);
    git('add', '--all');
  };
  const change = (changes) => {
    for (const one of changes) put(root, one.file, apply(one.from === null ? '' : read(one.file), one));
    git('add', '--all');
  };
  const save = (message) => git('commit', '--quiet', '--message', message);
  git('init', '--quiet', '--initial-branch=main');
  write(files);
  return { root, start, read, git, run, write, change, save };
}

function tests({ run }) {
  const { command, exit, output } = run('node --test --test-reporter=tap');
  const count = (word) => Number(new RegExp(`^# ${word} (\\d+)$`, 'm').exec(output)[1]);
  return { command, exit, tests: count('tests'), pass: count('pass'), fail: count('fail') };
}

function judged(page, { id, changes }, from) {
  const diff = page.git('diff', '--cached', '--no-color', from);
  return {
    id,
    tests: tests(page),
    check: page.run('lawcheck check --base main'),
    diff,
    lines: diff.split('\n').filter((line) => /^[+-](?![+-]{2} )/.test(line) && line.length > 1),
    files: Object.fromEntries([...new Set(changes.map(({ file }) => file))].map((file) => [file, page.read(file)])),
  };
}

function made(page, edit) {
  page.git('checkout', '--quiet', '-B', edit.id, 'main');
  page.change(edit.changes);
  const recorded = judged(page, edit, 'main');
  page.save(edit.id);
  return recorded;
}

function mended(page) {
  page.git('checkout', '--quiet', mend.of);
  page.change(mend.changes);
  const recorded = judged(page, mend, mend.of);
  page.save(mend.id);
  return recorded;
}

function withProse(page) {
  page.git('checkout', '--quiet', 'main');
  page.change(prose.changes);
  const edit = edits.find(({ id }) => id === prose.of);
  const rule = `.lawcheck/rules/${prose.rule}.md`;
  const of = judgedOf({ ...sources(), [rule]: page.read(rule) }, { edits, prose }, apply);
  const known = last.prose?.of === of ? last.prose : undefined;
  if (!known && !ask) throw new Error('The answers in record.json are about other sentences. Run node site/landing/record.mjs --ask, which calls the model.');
  if (known) put(page.root, '.lawcheck/verdicts', known.verdicts);
  else console.log(page.run('lawcheck check --review').output);
  page.git('add', '--all');
  page.save('A rule in prose, with the saved passes');
  const verdicts = page.read('.lawcheck/verdicts');
  const clean = page.run('lawcheck check --full');
  page.git('checkout', '--quiet', '-B', 'judged', 'main');
  page.change(edit.changes);
  const plain = page.run('lawcheck check --base main');
  const check = known ? known.check : page.run('lawcheck check --base main --review');
  const model = /model: (.+)/.exec(page.read('.lawcheck/config.yaml'))[1];
  return { of, asked: known ? known.asked : today, model, rule: page.read(rule).trimEnd(), verdicts, clean, plain, check };
}

function small() {
  const repo = repository('shop', shop.code);
  repo.save('The shop');
  repo.write(shop.law);
  chmodSync(join(repo.root, '.githooks/pre-commit'), 0o755);
  repo.git('add', '--all');
  repo.save('The law');
  const first = repo.run('lawcheck check --base main');
  repo.git('checkout', '--quiet', '-b', 'price');
  repo.write(shop.change);
  const { status, stderr } = repo.start('git', [...PERSON, '-c', 'core.hooksPath=.githooks', 'commit', '--message', shop.message]);
  if (status === 0 || repo.git('rev-list', '--count', 'main..HEAD') !== '0') throw new Error('The hook let the commit through.');
  repo.git('checkout', '--quiet', '--force', '-b', 'report', 'main');
  repo.write(shop.old);
  const debt = repo.run('lawcheck check --full --base main');
  return { first, commit: { command: `git commit -m "${shop.message}"`, exit: status, output: stderr.trimEnd() }, debt };
}

const show = (name, { command, output }) => console.log(`\n=== ${name}\n$ ${command}\n${output}`);

try {
  program('bin/lawcheck', `#!/bin/sh\nexec "${process.execPath}" "${TOOL}" "$@"\n`);
  const files = sources();
  const page = repository('page', { ...files, 'package.json': '{ "type": "module" }\n' });
  page.save('The page');
  const record = {
    lawcheck: page.run('lawcheck --version').output.replace(/^\D*/, ''),
    recorded: today,
    from: hashOf(files, { edits, mend, prose, shop }),
    clean: { tests: tests(page), check: page.run('lawcheck check --full') },
    edits: edits.map((edit) => made(page, edit)),
    mended: mended(page),
    prose: withProse(page),
    shop: small(),
  };
  writeFileSync(RECORD, `${JSON.stringify(record, null, 2)}\n`);
  for (const { id, tests: ran, check } of [...record.edits, record.mended]) console.log(`\n=== ${id}: ${ran.pass} of ${ran.tests} tests pass\n${check.output}`);
  for (const name of ['clean', 'plain', 'check']) show(`prose, ${name}`, record.prose[name]);
  for (const name of ['first', 'commit', 'debt']) show(`shop, ${name}`, record.shop[name]);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
