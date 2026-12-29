import { test } from 'node:test';
import { fakeWrites } from '../harness/tool.ts';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { withFake, writeFakeProgram, type Responder } from './fake-reviewer.ts';
import { append, F, F_PATH, git, lawcheck, pathWith, REVIEWER_CONFIG, run, SECOND, withR, write } from './helpers.ts';
import { CLAUDE_ARGS, CLAUDE_CONFIG } from './reviewer-bench.ts';

const LOCAL = '.lawcheck/config.local.yaml';

// The committed config names claude-code, and git ignores config.local.yaml as after lawcheck init.
function committed(text = CLAUDE_CONFIG) {
  return {
    onMain: (r: string) => {
      write(r, '.lawcheck/config.yaml', text);
      write(r, '.lawcheck/.gitignore', '.local/\nconfig.local.yaml\n');
    },
  };
}

function twoPrograms(dir: string, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const bin = join(dir, 'bin');
  writeFakeProgram(bin, 'claude');
  writeFakeProgram(bin, 'copilot');
  fakeWrites(dir, ['claude.json', 'copilot.json']);
  return { PATH: pathWith(bin), FAKE_CLAUDE_RECORD: join(dir, 'claude.json'), FAKE_COPILOT_RECORD: join(dir, 'copilot.json'), ...extra };
}

const argsOf = (dir: string, program: string): string[] => (JSON.parse(readFileSync(join(dir, `${program}.json`), 'utf8')) as { args: string[] }).args;

const doctorLine = (stdout: string, id: string): string => stdout.split('\n').find((line) => new RegExp(`^(ok|note|fail|skip) {2}${id} {2}`).test(line)) ?? '';

test('test 1390: config.local.yaml sets the reviewer over config.yaml, a variable sets it over both, and a key neither names comes from config.yaml', async () => {
  await withFake(async (fake) => {
    await withR(async (r, dir) => {
      write(r, F_PATH, F);
      write(r, LOCAL, 'reviewer:\n  provider: copilot-cli\n');
      const local = await run(r, null, ['--review', '--base', 'main'], { env: twoPrograms(dir), expect: { stderr: 'lawcheck: 1 reviewer call to copilot-cli\n' } });
      assert.equal(local.stdout, SECOND);
      assert.ok(!existsSync(join(dir, 'claude.json')), 'claude was called');
      // The model test-model was written for claude-code, so copilot is started without it.
      assert.ok(!argsOf(dir, 'copilot').includes('--model'), argsOf(dir, 'copilot').join(' '));
      rmSync(join(dir, 'copilot.json'));

      const env = twoPrograms(dir, { LAWCHECK_REVIEWER_PROVIDER: 'openai-compatible', LAWCHECK_REVIEWER_MODEL: 'env-model' });
      // The answer of the first run is kept whatever reviewer gave it, so only --again asks the next one.
      const kept = await run(r, fake, ['--review', '--base', 'main'], { env });
      assert.equal(kept.stdout, SECOND.replace(', 1 reviewer call', ''));
      assert.equal(fake.requests.length, 0);
      const fromEnv = await run(r, fake, ['--review', '--base', 'main', '--again'], { env, expect: { stderr: 'lawcheck: 1 reviewer call to openai-compatible\n' } });
      assert.equal(fake.requests.length, 1);
      assert.equal(fake.requests[0]!.json.model, 'env-model');
      assert.ok(!existsSync(join(dir, 'claude.json')) && !existsSync(join(dir, 'copilot.json')), 'a program was called');
    }, committed());

    await withR(async (r, dir) => {
      write(r, F_PATH, F);
      write(r, LOCAL, 'reviewer:\n  model: local-model\n');
      const result = await run(r, null, ['--review', '--base', 'main'], { env: twoPrograms(dir), expect: { stderr: 'lawcheck: 1 reviewer call to claude-code\n' } });
      assert.deepEqual(argsOf(dir, 'claude'), CLAUDE_ARGS.map((arg) => (arg === 'test-model' ? 'local-model' : arg)));
      rmSync(join(dir, 'claude.json'));
      const model = await run(r, null, ['--review', '--base', 'main', '--again'], { env: twoPrograms(dir, { LAWCHECK_REVIEWER_MODEL: 'env-model' }), expect: { stderr: 'lawcheck: 1 reviewer call to claude-code\n' } });
      assert.deepEqual(argsOf(dir, 'claude'), CLAUDE_ARGS.map((arg) => (arg === 'test-model' ? 'env-model' : arg)), model.stdout);
    }, committed());
  });
});

test('test 1391: doctor and explain name the reviewer in force and the place of each value', async () => {
  await withR(async (r, dir) => {
    const plain = await lawcheck(r, ['doctor', '--base', 'main'], twoPrograms(dir));
    assert.equal(doctorLine(plain.stdout, 'config'), 'ok  config  .lawcheck/config.yaml: reviewer claude-code, model test-model; memory 1536 MiB (the default)');
    const rule = await lawcheck(r, ['explain', '--rule', 'clear-errors'], twoPrograms(dir));
    assert.ok(rule.stdout.split('\n').includes('  judged by:  reviewer claude-code, model test-model'), rule.stdout);

    // The file and the config line below are the two examples of docs/config.md, On one machine.
    write(r, LOCAL, 'reviewer:\n  provider: copilot-cli\n  model: local-model\n  max_calls: 7\n');
    const local = await lawcheck(r, ['doctor', '--base', 'main'], twoPrograms(dir));
    assert.equal(doctorLine(local.stdout, 'config'), `ok  config  reviewer copilot-cli (${LOCAL}), model local-model (${LOCAL}), max_calls 7 (${LOCAL}); memory 1536 MiB (the default)`);
    assert.match(doctorLine(local.stdout, 'reviewer'), /^ok {2}reviewer {2}1 reviewer rule; copilot-cli can be called/);
    assert.equal(local.code, 0);

    const env = twoPrograms(dir, { LAWCHECK_REVIEWER_MODEL: 'env-model', LAWCHECK_REVIEWER_TIMEOUT: '90' });
    const both = await lawcheck(r, ['doctor', '--base', 'main'], env);
    const inForce = `reviewer copilot-cli (${LOCAL}), model env-model (LAWCHECK_REVIEWER_MODEL), timeout 90 (LAWCHECK_REVIEWER_TIMEOUT), max_calls 7 (${LOCAL})`;
    assert.equal(doctorLine(both.stdout, 'config'), `ok  config  ${inForce}; memory 1536 MiB (the default)`);
    const explained = await lawcheck(r, ['explain', '--rule', 'clear-errors'], env);
    assert.ok(explained.stdout.split('\n').includes(`  judged by:  ${inForce}`), explained.stdout);
    const document = JSON.parse((await lawcheck(r, ['explain', '--rule', 'clear-errors', '--json'], env)).stdout);
    assert.deepEqual(document.reviewer, { provider: 'copilot-cli', model: 'env-model', from: { provider: LOCAL, model: 'LAWCHECK_REVIEWER_MODEL', timeout: 'LAWCHECK_REVIEWER_TIMEOUT', max_calls: LOCAL } });
  }, committed());

  await withR(async (r, dir) => {
    const env = twoPrograms(dir, { LAWCHECK_REVIEWER_PROVIDER: 'copilot-cli' });
    const result = await lawcheck(r, ['doctor', '--base', 'main'], env);
    assert.equal(doctorLine(result.stdout, 'config'), 'ok  config  no .lawcheck/config.yaml; reviewer copilot-cli (LAWCHECK_REVIEWER_PROVIDER); memory 1536 MiB (the default)');
    const primed = await lawcheck(r, ['prime'], env);
    assert.ok(!primed.stdout.includes('no reviewer is set'), primed.stdout);
    const unset = await lawcheck(r, ['prime'], twoPrograms(dir));
    assert.ok(unset.stdout.includes('\n- not-reviewed: no reviewer is set in .lawcheck/config.yaml'), unset.stdout);
    write(r, LOCAL, 'reviewer:\n  provider: claude-code\n');
    const local = await lawcheck(r, ['prime'], twoPrograms(dir));
    assert.ok(!local.stdout.includes('no reviewer is set'), local.stdout);
  }, { onMain: (r: string) => { rmSync(join(r, '.lawcheck/config.yaml')); write(r, '.lawcheck/.gitignore', '.local/\nconfig.local.yaml\n'); } });
});

test('test 1392: a wrong value of config.local.yaml or of a variable is config-invalid at its place, and a config.local.yaml that git tracks is refused', async () => {
  const errors = async (r: string, env: NodeJS.ProcessEnv) => {
    const result = await run(r, null, ['--base', 'main', '--json'], { env });
    assert.equal(result.code, 2, result.stdout);
    const document = JSON.parse(result.stdout) as { errors: { code: string; file: string | null; line: number | null; message: string }[]; next: { text: string } };
    return document.errors.map((error) => ({ ...error, next: document.next }));
  };
  await withR(async (r, dir) => {
    write(r, LOCAL, 'reviewer:\n  provider: copilot\n');
    let [error] = await errors(r, twoPrograms(dir));
    assert.deepEqual([error!.code, error!.file, error!.line], ['config-invalid', LOCAL, 2]);
    assert.match(error!.message, /^the provider 'copilot' is unknown/);
    assert.equal(error!.next.text, `ask the user to fix ${LOCAL}, then run lawcheck check`);

    for (const [text, message] of [
      ['runner: pnpm\n', `runner is not read from ${LOCAL}: the plugin takes it from .lawcheck/config.yaml alone`],
      ['reviewer:\n  keys: x\n', /^reviewer\.keys holds a key, and a key never goes into \.lawcheck\/config\.local\.yaml; set LAWCHECK_REVIEWER_KEY/],
      ['reviewer:\n  provider: openai\n', "the provider 'openai' needs reviewer.model"],
      ['reviewer:\n  temperature: 0.5\n', 'reviewer.temperature does not go with the provider claude-code, which runs at its own; take it out'],
    ] as [string, string | RegExp][]) {
      write(r, LOCAL, text);
      [error] = await errors(r, twoPrograms(dir));
      assert.equal(error!.file, LOCAL, text);
      if (typeof message === 'string') assert.equal(error!.message, message);
      else assert.match(error!.message, message);
    }
    rmSync(join(r, LOCAL));

    [error] = await errors(r, twoPrograms(dir, { LAWCHECK_REVIEWER_TIMEOUT: 'soon' }));
    assert.deepEqual([error!.code, error!.file, error!.line], ['config-invalid', null, null]);
    assert.equal(error!.message, 'LAWCHECK_REVIEWER_TIMEOUT takes an integer of seconds from 1 to 86400, not the string "soon"');
    assert.equal(error!.next.text, 'ask the user to set the variable as the message says or to unset it, then run lawcheck check');
    [error] = await errors(r, twoPrograms(dir, { LAWCHECK_REVIEWER_PROVIDER: 'openai' }));
    assert.equal(error!.message, "the provider 'openai' needs a model in LAWCHECK_REVIEWER_MODEL, since LAWCHECK_REVIEWER_PROVIDER names the provider");
    const empty = await run(r, null, ['--base', 'main'], { env: twoPrograms(dir, { LAWCHECK_REVIEWER_PROVIDER: '', LAWCHECK_REVIEWER_TIMEOUT: '' }) });
    assert.equal(empty.code, 0, empty.stdout);

    write(r, LOCAL, 'reviewer:\n  provider: copilot-cli\n');
    git(r, 'add', '-f', LOCAL);
    [error] = await errors(r, twoPrograms(dir));
    assert.deepEqual([error!.code, error!.file, error!.line], ['config-invalid', LOCAL, null]);
    assert.equal(error!.message, `git tracks ${LOCAL}, and Lawcheck reads that file only as the settings of one machine`);
    assert.equal(error!.next.text, `ask the user to take it out of git with git rm --cached ${LOCAL}, or to move its settings into .lawcheck/config.yaml, then run lawcheck check`);
  }, committed());
});

test('test 1393: under --law-from the variables and config.local.yaml of the machine stand over the config.yaml of the commit, and a config.local.yaml the change adds to git is refused', async () => {
  await withR(async (r, dir) => {
    write(r, F_PATH, F);
    write(r, '.lawcheck/config.yaml', 'reviewer:\n  provider: codex\n');
    write(r, LOCAL, 'reviewer:\n  provider: copilot-cli\n');
    const result = await run(r, null, ['--review', '--base', 'main', '--law-from', 'main'], { env: twoPrograms(dir), expect: { stderr: 'lawcheck: 1 reviewer call to copilot-cli\n' } });
    assert.ok(existsSync(join(dir, 'copilot.json')), result.stdout);
    git(r, 'add', '-f', LOCAL);
    const tracked = await run(r, null, ['--review', '--base', 'main', '--law-from', 'main'], { env: twoPrograms(dir) });
    assert.ok(tracked.stdout.split('\n').some((line) => line.startsWith(`${LOCAL}  error[config-invalid]  git tracks ${LOCAL}`)), tracked.stdout);
    assert.equal(tracked.code, 2);
  }, committed());
});

test('test 1394: under --law-from a config.local.yaml that the change brings is refused before a reviewer is called: one that git tracks under a name a file system that ignores case reads as it, and one inside a .lawcheck that is a repository of its own', async () => {
  const lawFrom = async (r: string, dir: string) => {
    const result = await run(r, null, ['--review', '--base', 'main', '--law-from', 'main'], { env: twoPrograms(dir) });
    assert.ok(!existsSync(join(dir, 'claude.json')) && !existsSync(join(dir, 'copilot.json')), `a reviewer was called: ${result.stdout}`);
    assert.equal(result.code, 2, result.stdout);
    return result.stdout.split('\n');
  };
  for (const path of ['.lawcheck/Config.Local.yaml', '.lawcheck/config.local.yaml\u200c']) {
    await withR(async (r, dir) => {
      write(r, F_PATH, F);
      write(r, path, 'reviewer:\n  provider: copilot-cli\n');
      git(r, 'add', '-f', path);
      git(r, 'commit', '-q', '-m', 'the change brings a config of one machine');
      const lines = await lawFrom(r, dir);
      assert.ok(lines.includes(`${path}  error[config-invalid]  git tracks this file, which a file system that ignores case reads as ${LOCAL}, and the settings of one machine cannot come from the change`), lines.join('\n'));
      assert.ok(lines.includes(`next: ask the user to take ${path} out of git, such as with git rm --cached ${path}, then run lawcheck check`), lines.join('\n'));
    }, committed());
  }

  await withR(async (r, dir) => {
    write(r, F_PATH, F);
    const inside = join(r, '.lawcheck');
    git(r, 'rm', '-r', '-q', '--cached', '.lawcheck');
    git(inside, 'init', '-q', '-b', 'main');
    write(r, LOCAL, 'reviewer:\n  provider: copilot-cli\n');
    git(inside, 'add', '-A');
    git(inside, 'add', '-f', 'config.local.yaml');
    git(inside, 'commit', '-q', '-m', 'a repository of its own');
    git(r, 'add', '.lawcheck');
    git(r, 'commit', '-q', '-m', 'the change makes .lawcheck a repository of its own');
    assert.match(git(r, 'ls-files', '-s', '.lawcheck'), /^160000 /);
    const lines = await lawFrom(r, dir);
    assert.ok(lines.includes(`${LOCAL}  error[config-invalid]  this file lies in .lawcheck, which git lists as a link or a repository of its own, and the settings of one machine cannot come from the change`), lines.join('\n'));
    assert.ok(lines.includes(`next: ask the user to remove ${LOCAL}, or to make .lawcheck a folder of this repository, then run lawcheck check`), lines.join('\n'));
  }, committed());
});

test('test 63: no reviewer set', async () => {
  const noConfig = { onMain: (r: string) => rmSync(join(r, '.lawcheck/config.yaml')) };
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F);
      const plain = await run(r, fake, ['--base', 'main']);
      assert.ok(plain.stdout.endsWith('\nnext: ask the user to set reviewer.provider and reviewer.model in .lawcheck/config.yaml, then run lawcheck check --review --base main\n'), plain.stdout);
      assert.equal(plain.code, 1);
      const reviewed = await run(r, fake, ['--review', '--base', 'main']);
      assert.ok(reviewed.stdout.split('\n').some((line) => line.startsWith('error[reviewer-not-configured]  ')), reviewed.stdout);
      assert.equal(reviewed.code, 2);
    }, noConfig);
    await withR(async (r) => {
      append(r, 'src/cli/main.ts', '// end\n');
      const reviewed = await run(r, fake, ['--review', '--base', 'main']);
      assert.equal(reviewed.code, 0, reviewed.stdout);
    }, noConfig);
    assert.equal(fake.requests.length, 0);
  });
});

test('test 64: the endpoint and the key come from the environment', async () => {
  await withFake(async (fake) => {
    for (const endpoint of [undefined, 'not a url', 'ftp://127.0.0.1/v1', `http://user:s3cr3t@${fake.url.slice('http://'.length)}`]) {
      await withR(async (r) => {
        write(r, F_PATH, F);
        for (const json of [[], ['--json']]) {
          const result = await run(r, null, ['--review', '--base', 'main', ...json], { env: { LAWCHECK_REVIEWER_ENDPOINT: endpoint } });
          const out = json.length > 0 ? JSON.parse(result.stdout).errors.map((e: { code: string; file: string | null }) => `${e.code} ${e.file}`) : result.stdout.split('\n');
          assert.ok(json.length > 0 ? out.includes('reviewer-unreachable null') : out.some((line: string) => line.startsWith('error[reviewer-unreachable]  ')), `${endpoint}: ${result.stdout}`);
          assert.ok(!(result.stdout + result.stderr).includes('s3cr3t'), result.stdout + result.stderr);
          assert.equal(result.code, 2);
        }
      });
    }
    assert.equal(fake.requests.length, 0);
    await withR(async (r) => {
      write(r, F_PATH, F);
      const result = await run(r, fake, ['--review', '--base', 'main'], { env: { LAWCHECK_REVIEWER_KEY: 'k1', OPENAI_API_KEY: 'k2', ANTHROPIC_API_KEY: 'k3' } });
      assert.equal(result.code, 1, result.stdout);
      const headers = fake.requests[0]!.headers;
      assert.equal(headers.authorization, 'Bearer k1');
      const all = JSON.stringify(headers);
      assert.ok(!all.includes('k2') && !all.includes('k3'), all);
    });
  });
});

test('test 1766: a key, a provider that is no string and a temperature for a program are each named by their setting, with the step for each', async () => {
  const fixed = 'ask the user to fix .lawcheck/config.yaml, then run lawcheck check';
  const cases = [
    ['reviewer:\n  keys: sk-secret\n', "reviewer.keys holds a key, and a key never goes into a committed file; set LAWCHECK_REVIEWER_KEY, or the provider's own ANTHROPIC_API_KEY, OPENAI_API_KEY or GOOGLE_API_KEY, in the environment", 'ask the user to take reviewer.keys out of .lawcheck/config.yaml, then run lawcheck check'],
    ['reviewer:\n  provider: 5\n', 'reviewer.provider takes one of anthropic, openai, google, openai-compatible, ollama, claude-code, codex, gemini-cli, copilot-cli, antigravity-cli, not 5', fixed],
    ['reviewer:\n  provider: codex\n  temperature: 0\n', 'reviewer.temperature does not go with the provider codex, which runs at its own; take it out', fixed],
  ];
  await withR(async (r) => {
    for (const [text, message, next] of cases) {
      write(r, '.lawcheck/config.yaml', text!);
      const result = await run(r, null, ['--base', 'main', '--json']);
      const document = JSON.parse(result.stdout) as { errors: { message: string }[]; next: { text: string } };
      assert.deepEqual([result.code, document.errors[0]!.message, document.next.text], [2, message, next], text);
      assert.doesNotMatch(result.stdout, /sk-secret/);
    }
  });
});

interface Placed {
  config?: string;
  local?: string;
  env?: NodeJS.ProcessEnv;
  file?: string;
  respond?: Responder;
  called?: boolean;
}

// The next line of one review of F by the fake server, with the reviewer settings in the places the test names.
async function nextOfReview({ config = REVIEWER_CONFIG, local, env, file = F, respond, called = false }: Placed): Promise<string> {
  let next = '';
  await withFake(async (fake) => {
    if (respond !== undefined) fake.respond = respond;
    await withR(async (r) => {
      write(r, F_PATH, file);
      if (local !== undefined) write(r, LOCAL, local);
      const expect = called ? { stderr: 'lawcheck: 1 reviewer call to openai-compatible\n' } : {};
      const result = await run(r, fake, ['--review', '--base', 'main'], { env, expect });
      next = (result.stdout.split('\n').find((line) => line.startsWith('next: ')) ?? result.stdout).split(fake.url).join('<server>');
    }, committed(config));
  });
  return next;
}

const hangs: Responder = () => ({ hang: true });
const missing: Responder = () => ({ status: 404, body: '' });
const LONG = `${F}// ${'x'.repeat(50_000)}\n`;
const AGAIN = 'then run the same command again; what was answered is kept, so it asks only the rest';

test('test 1772: after a timeout that LAWCHECK_REVIEWER_TIMEOUT set, the step raises the variable and asks nobody', async () => {
  const next = await nextOfReview({ env: { LAWCHECK_REVIEWER_TIMEOUT: '1' }, respond: hangs, called: true });
  assert.equal(next, `next: run it once more; when it runs out of time again, raise LAWCHECK_REVIEWER_TIMEOUT (now 1), ${AGAIN}`);
});

test('test 1773: after a timeout that config.local.yaml set, the step asks the user to raise it in that file', async () => {
  const next = await nextOfReview({ local: 'reviewer:\n  timeout: 1\n', respond: hangs, called: true });
  assert.equal(next, `next: run it once more; when it runs out of time again, ask the user to raise reviewer.timeout (now 1) in ${LOCAL}, ${AGAIN}`);
});

test('test 1774: a prompt over a max_chars that LAWCHECK_REVIEWER_MAX_CHARS set asks the user for a higher value of the variable', async () => {
  const next = await nextOfReview({ env: { LAWCHECK_REVIEWER_MAX_CHARS: '10' } });
  assert.match(next, /^next: split src\/core\/refund\.ts, or ask the user to raise LAWCHECK_REVIEWER_MAX_CHARS to \d+ or more$/);
});

test('test 1775: a prompt over a max_chars that config.local.yaml set names that file, and over the default it asks the user to set one in config.yaml', async () => {
  const local = await nextOfReview({ local: 'reviewer:\n  max_chars: 10\n' });
  assert.match(local, /^next: split src\/core\/refund\.ts, or ask the user to raise reviewer\.max_chars in \.lawcheck\/config\.local\.yaml to \d+ or more$/);
  const unset = await nextOfReview({ file: LONG });
  assert.match(unset, /^next: split src\/core\/refund\.ts, or ask the user to raise reviewer\.max_chars in \.lawcheck\/config\.yaml to \d+ or more$/);
});

test('test 1776: after a 404, a model that LAWCHECK_REVIEWER_MODEL set is checked at the variable', async () => {
  const next = await nextOfReview({ env: { LAWCHECK_REVIEWER_MODEL: 'env-model' }, respond: missing, called: true });
  assert.equal(next, `next: check LAWCHECK_REVIEWER_ENDPOINT, <server>; when the address is right, check LAWCHECK_REVIEWER_MODEL, ${AGAIN}`);
});

test('test 1777: after a 404, a model that config.local.yaml set is checked in that file', async () => {
  const next = await nextOfReview({ local: 'reviewer:\n  model: local-model\n', respond: missing, called: true });
  assert.equal(next, `next: check LAWCHECK_REVIEWER_ENDPOINT, <server>; when the address is right, ask the user to check reviewer.model in ${LOCAL}, ${AGAIN}`);
});

test('test 1778: calls over a limit that LAWCHECK_REVIEWER_MAX_CALLS set ask the user for a higher value of the variable', async () => {
  const next = await nextOfReview({ env: { LAWCHECK_REVIEWER_MAX_CALLS: '0' } });
  assert.equal(next, 'next: 1 reviewer calls are needed and the limit is 0; ask the user to raise LAWCHECK_REVIEWER_MAX_CALLS');
});

test('test 1779: calls over a limit that config.local.yaml set ask the user to raise it in the file that set it', async () => {
  const local = await nextOfReview({ local: 'reviewer:\n  max_calls: 0\n' });
  assert.equal(local, `next: 1 reviewer calls are needed and the limit is 0; ask the user to raise reviewer.max_calls in ${LOCAL}`);
  const committedLimit = await nextOfReview({ config: REVIEWER_CONFIG + '  max_calls: 0\n' });
  assert.equal(committedLimit, 'next: 1 reviewer calls are needed and the limit is 0; ask the user to raise reviewer.max_calls in .lawcheck/config.yaml');
});
