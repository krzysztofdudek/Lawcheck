import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { type Fake, withFake } from '../acceptance/fake-reviewer.ts';
import { CLI, F, F_PATH, F_PRIME, git, GIT_ENV, inTemp, LANGUAGES_SAMPLE, lawcheckAt, makeR, read, REVIEWER_LAW, ROOT, write } from '../acceptance/helpers.ts';

const FAILING_PATH = 'src/core/charge.ts';
const LAW = '.lawcheck/law.yaml';
const VERDICTS = '.lawcheck/verdicts';
const FAILURES = '.lawcheck/.local/failures';
const LOCAL_MODEL = 'the-model-of-one-machine';
const NAMED = ['cs/domain/Order.cs', 'java/src/main/java/com/acme/domain/Order.java', 'kotlin/src/main/kotlin/com/acme/k/domain/Order.kt', 'ruby/domain/order.rb', 'rust/src/domain/mod.rs'];

// A release as the test runs it: its program, and the schemas its JSON is held to. The candidate is held to those of this checkout.
interface Release {
  version: string;
  cli: string;
  schemas?: string;
}

const CANDIDATE: Release = { version: 'the candidate', cli: CLI };

// A document of a release keeps the promise that release made, and its schemas lie in its tag. The npm package does not hold them.
function schemasOf(version: string, dir: string): string {
  const { repository } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { repository: { url: string } };
  const at = join(dir, 'release');
  git(dir, 'init', '-q', at);
  git(at, 'fetch', '-q', '--depth', '1', repository.url.replace(/^git\+/, ''), `refs/tags/v${version}`);
  git(at, 'checkout', '-q', 'FETCH_HEAD', '--', 'tests/harness/schemas');
  return join(at, 'tests/harness/schemas');
}

// The release before the candidate is the version npm calls latest: every alpha and every stable release moves that tag (the job publish of release.yml), and the release gate runs before the candidate is published.
function installPrevious(t: TestContext, dir: string): Release {
  const prefix = join(dir, 'previous');
  execFileSync('npm', ['install', '--prefix', prefix, '--no-audit', '--no-fund', 'lawcheck@latest'], {
    env: { ...GIT_ENV, npm_config_cache: join(dir, 'npm-cache'), npm_config_update_notifier: 'false' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const home = join(prefix, 'node_modules', 'lawcheck');
  const { version } = JSON.parse(readFileSync(join(home, 'package.json'), 'utf8')) as { version: string };
  t.diagnostic(`the release before the candidate: lawcheck ${version}`);
  return { version, cli: join(home, 'dist', 'cli.js'), schemas: schemasOf(version, dir) };
}

const runOf = ({ cli, schemas }: Release, repo: string, args: string[], env: NodeJS.ProcessEnv = {}) => lawcheckAt(cli, repo, args, { env, expect: { schemas } });

const list = (folder: string): string[] => (existsSync(folder) ? readdirSync(folder).sort() : []);

// The sample has two script rules, waivers and a reviewer rule. One file passes the reviewer rule and one fails it.
function reviewed(dir: string): string {
  const r = makeR(dir);
  write(r, F_PATH, F_PRIME);
  write(r, FAILING_PATH, F);
  return r;
}

// The same repository as one machine of a team has it: the law names a signer, and config.local.yaml sets another model.
function signed(dir: string, signer: string): string {
  const r = makeR(dir, {
    onMain: (repo) => {
      write(repo, LAW, `${REVIEWER_LAW}\nsigners:\n  alice: ${signer}\n`);
      write(repo, '.lawcheck/.gitignore', '.local/\nconfig.local.yaml\n');
    },
  });
  write(r, '.lawcheck/config.local.yaml', `reviewer:\n  model: ${LOCAL_MODEL}\n`);
  write(r, F_PATH, F_PRIME);
  write(r, FAILING_PATH, F);
  return r;
}

// A repository with files of the five languages whose declarations the reader cache keeps.
function languages(dir: string): string {
  const repo = join(dir, 'l');
  cpSync(LANGUAGES_SAMPLE, repo, { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'l');
  git(repo, 'checkout', '-q', '-b', 'work');
  return repo;
}

interface Handover {
  writer: Release;
  reader: Release;
  dir: string;
}

// What the writer reviewed costs the reader no call, and the reader says and writes what it does in a repository where nobody was before it.
async function reviewsPassOn({ writer, reader, dir }: Handover, fake: Fake, make: (dir: string) => string, env: NodeJS.ProcessEnv): Promise<string> {
  const review = (release: Release, repo: string) => runOf(release, repo, ['check', '--review', '--base', 'main'], { ...env, LAWCHECK_REVIEWER_ENDPOINT: fake.url });
  const before = fake.requests.length;
  const worked = make(join(dir, 'worked'));
  const wrote = await review(writer, worked);
  assert.equal(wrote.code, 1, wrote.stdout);
  assert.equal(fake.requests.length, before + 2, `${writer.version} asks about both files`);
  const passes = read(worked, VERDICTS);
  assert.equal(passes.split('\n').filter((line) => line !== '').length, 1, passes);
  const failures = list(join(worked, FAILURES));
  assert.equal(failures.length, 1, `${writer.version} keeps the failure`);

  const after = await review(reader, worked);
  assert.equal(fake.requests.length, before + 2, `${reader.version} asked the reviewer again:\n${after.stdout}`);
  assert.equal(read(worked, VERDICTS), passes);
  assert.deepEqual(list(join(worked, FAILURES)), failures);

  // The same repository with nothing of the writer in it: the reader asks for itself, and its second run is the one to compare with.
  const fresh = make(join(dir, 'fresh'));
  await review(reader, fresh);
  assert.equal(fake.requests.length, before + 4);
  const alone = await review(reader, fresh);
  assert.deepEqual([after.code, after.stdout], [alone.code, alone.stdout]);
  assert.equal(read(fresh, VERDICTS), passes, `${reader.version} writes a pass as ${writer.version} wrote it`);
  return passes;
}

async function cachePassesOn({ writer, reader, dir }: Handover): Promise<void> {
  const uses = ['check', ...NAMED, '--json'];
  const worked = languages(join(dir, 'worked-uses'));
  const wrote = await runOf(writer, worked, uses);
  assert.equal(wrote.code, 1, wrote.stdout);
  assert.deepEqual(list(join(worked, '.lawcheck/.local/readers')), ['csharp', 'jvm', 'ruby', 'rust'], `${writer.version} leaves its reader cache`);
  const after = await runOf(reader, worked, uses);
  const alone = await runOf(reader, languages(join(dir, 'fresh-uses')), uses);
  assert.deepEqual([after.code, after.stdout], [alone.code, alone.stdout]);
}

async function passOn(handover: Handover): Promise<void> {
  const { dir } = handover;
  const pair = generateKeyPairSync('ed25519');
  const [d, x] = [pair.privateKey.export({ format: 'jwk' }).d!, pair.publicKey.export({ format: 'jwk' }).x!];
  await withFake(async (fake) => {
    await reviewsPassOn({ ...handover, dir: join(dir, 'plain') }, fake, reviewed, {});
    const asked = fake.requests.length;
    const passes = await reviewsPassOn({ ...handover, dir: join(dir, 'signed') }, fake, (at) => signed(at, x), { LAWCHECK_SIGNING_KEY: d });
    assert.match(passes, /^[0-9a-f]{32} clear-errors alice \S+\n$/, 'the pass carries the signature of the signer');
    assert.deepEqual([...new Set(fake.requests.slice(asked).map((request) => request.json.model))], [LOCAL_MODEL], 'both releases take the model of config.local.yaml');
  });
  await cachePassesOn(handover);
}

test('test 1395: the candidate reads what the release before it left in a repository: its passes and its kept failure cost no reviewer call, and its reader cache changes no output (network)', async (t) => {
  await inTemp((dir) => passOn({ writer: installPrevious(t, dir), reader: CANDIDATE, dir }));
});

// In a team CI can run an older Lawcheck than a laptop.
test('test 2261: the release before reads what the candidate left in a repository: its passes, signed ones too, and its kept failure cost no reviewer call, and its reader cache changes no output (network)', async (t) => {
  await inTemp((dir) => passOn({ writer: CANDIDATE, reader: installPrevious(t, dir), dir }));
});
