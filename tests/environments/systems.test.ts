import { test } from 'node:test';
import { platformSkip, startShell } from '../harness/tool.ts';
import type { Shell } from '../harness/tool.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withFake } from '../acceptance/fake-reviewer.ts';
import { D, D_PATH, F, F_PATH, findingLines, git, GIT_ENV, inTemp, KEY_F, lawcheck, makeR, makeSample, PROMPT_F, ROOT, TEST4, write } from '../acceptance/helpers.ts';
import { exampleText } from '../harness/examples.ts';

const WINDOWS = process.platform === 'win32';

function ignoresCase(dir: string): boolean {
  const probe = join(dir, 'case-probe');
  writeFileSync(probe, '');
  return existsSync(join(dir, 'CASE-PROBE'));
}

// The answer of lawcheck explain src/core/price.ts in S.
function priceBlock(): string {
  return exampleText('explain-price');
}

test('test 202: on a file system that ignores case, explain SRC/core/price.ts answers for src/core/price.ts, the file git lists', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  await inTemp(async (dir) => {
    assert.ok(ignoresCase(dir), 'the file system of this system ignores case, as PLATFORM_SKIPS says');
    const s = makeSample(dir);
    const run = await lawcheck(s, ['explain', 'SRC/core/price.ts']);
    assert.equal(run.stdout, priceBlock());
    assert.equal(run.code, 0);
    const lower = await lawcheck(s, ['explain', 'src/core/price.ts']);
    assert.equal(lower.stdout, run.stdout);
  });
});

test('test 202: control, where the file system tells case apart, SRC/core/price.ts is a file that does not exist yet', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  await inTemp(async (dir) => {
    assert.ok(!ignoresCase(dir), 'the file system of this system tells case apart, as PLATFORM_SKIPS says');
    const run = await lawcheck(makeSample(dir), ['explain', 'SRC/core/price.ts']);
    assert.equal(run.stdout.split('\n')[0], 'SRC/core/price.ts  (does not exist yet)');
    assert.equal(run.code, 0);
  });
});

test('test 203: names in NFC and in NFD are judged, and each finding names the file as git lists it', async () => {
  await inTemp(async (dir) => {
    const s = makeSample(dir);
    const composed = 'src/core/caf\u00e9.ts';
    const decomposed = 'src/core/an\u0303o.ts';
    write(s, composed, 'console.log(1);\n');
    write(s, decomposed, 'console.log(2);\n');
    const listed = execFileSync('git', ['ls-files', '-z', '--others', '--exclude-standard'], { cwd: s, env: GIT_ENV }).toString('utf8').split('\0').filter((p) => p !== '').sort();
    assert.equal(listed.length, 2);
    const run = await lawcheck(s, ['check', '--base', 'main']);
    assert.deepEqual(findingLines(run.stdout), listed.map((path) => `${path}:1  error[no-console]  writes to the terminal with console.log`));
    assert.equal(run.code, 1);
    const json = JSON.parse((await lawcheck(s, ['check', '--base', 'main', '--json'])).stdout);
    assert.deepEqual(json.findings.map((f: { file: string }) => f.file), listed);
  });
});

test('test 204: a checkout with core.autocrlf=true sends the reviewer the prompt of the LF checkout and keys its verdict the same', async () => {
  await withFake(async (fake) => {
    await inTemp(async (dir) => {
      const r = makeR(dir);
      write(r, F_PATH, F);
      git(r, 'add', '-A');
      git(r, 'commit', '-q', '-m', 'refund');
      git(dir, 'clone', '-q', '-c', 'core.autocrlf=true', '--branch', 'work', pathToFileURL(r).href, 'crlf');
      const clone = join(dir, 'crlf');
      assert.ok(readFileSync(join(clone, F_PATH), 'utf8').includes('\r\n'), 'the checkout holds CRLF');
      const run = await lawcheck(clone, ['check', '--review', '--base', 'origin/main'], { LAWCHECK_REVIEWER_ENDPOINT: fake.url });
      assert.equal(run.code, 1, run.stdout);
      assert.equal(fake.requests.length, 1);
      assert.equal(fake.requests[0]!.json.messages[0].content, PROMPT_F);
      assert.deepEqual(readdirSync(join(clone, '.lawcheck', '.local', 'failures')), [`${KEY_F}.json`]);
    });
  });
});

// Each shell starts the installed lawcheck by its bare name from PATH, as a user types it.
const SHELLS: Shell[] = WINDOWS ? ['PowerShell', 'cmd', 'Git Bash'] : ['sh'];

test('test 205: the packed tarball, installed globally without the network, starts from every shell of the system and checks the sample', async () => {
  await inTemp(async (dir) => {
    execFileSync('npm', ['pack', '--ignore-scripts', '--silent', '--pack-destination', dir], { cwd: ROOT, env: GIT_ENV, shell: WINDOWS, stdio: ['ignore', 'pipe', 'pipe'] });
    const [tarball] = readdirSync(dir).filter((name) => name.endsWith('.tgz'));
    assert.ok(tarball !== undefined, 'npm pack made a tarball');
    // The npm cache holds the dependencies' files but not their registry entries, so the unpacked tarball gets them from this checkout and npm installs it offline as a folder, with the shims of a global install.
    mkdirSync(join(dir, 'unpacked'));
    execFileSync('tar', ['-xzf', join(dir, tarball), '-C', join(dir, 'unpacked')], { stdio: 'ignore' });
    const unpacked = join(dir, 'unpacked', 'package');
    for (const name of Object.keys(JSON.parse(readFileSync(join(unpacked, 'package.json'), 'utf8')).dependencies)) {
      cpSync(join(ROOT, 'node_modules', name), join(unpacked, 'node_modules', name), { recursive: true });
    }
    const prefix = join(dir, 'prefix');
    execFileSync('npm', ['install', '--global', '--prefix', prefix, '--offline', '--no-audit', '--no-fund', '--silent', unpacked], { cwd: dir, env: GIT_ENV, shell: WINDOWS, stdio: ['ignore', 'pipe', 'pipe'] });
    const bin = WINDOWS ? prefix : join(prefix, 'bin');
    assert.ok(lstatSync(join(bin, WINDOWS ? 'lawcheck.cmd' : 'lawcheck')).isFile() || lstatSync(join(bin, 'lawcheck')).isSymbolicLink());
    const s = makeSample(dir);
    write(s, D_PATH, D);
    const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
    // Git Bash's /tmp is the folder TMP names, and it warns on standard error when it cannot reach it; this folder is made once, before the first run, not a moment before each run as the harness's own.
    const bashTemp = join(dir, 'bash-temp');
    mkdirSync(bashTemp);
    for (const shell of SHELLS) {
      for (const [line, code, stdout] of [
        ['lawcheck --version', 0, `${version}\n`],
        ['lawcheck check --base main', 1, TEST4],
      ] as const) {
        const env = { PATH: [bin, GIT_ENV.PATH].join(delimiter), ...(shell === 'Git Bash' ? { TMP: bashTemp, TEMP: bashTemp } : {}) };
        const run = await startShell({ shell, line }, s, GIT_ENV, { env }).ended;
        assert.equal(run.stdout, stdout, `${shell}: ${line}`);
        assert.equal(run.stderr, '', `${shell}: ${line}`);
        assert.equal(run.code, code, `${shell}: ${line}`);
      }
    }
    assert.deepEqual(readdirSync(bashTemp), [], 'Git Bash and the lawcheck it started left nothing in the temporary folder');
  });
});
