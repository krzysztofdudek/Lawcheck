import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { anthropic, defaultAnswer, openai, withFake, writeFakeClaude } from './fake-reviewer.ts';
import type { Fake } from './fake-reviewer.ts';
import { fakeWrites } from '../harness/tool.ts';
import { F, F_PATH, KEY_F, lawcheck, pathWith, read, REVIEWER_LAW, SECOND, withR, write } from './helpers.ts';

const CONFIG = '.lawcheck/config.yaml';
const LOCAL = '.lawcheck/config.local.yaml';

const TWO = `reviewers:
  quick:
    provider: openai-compatible
    model: quick-model
  careful:
    provider: anthropic
    model: careful-model

default_reviewer: quick
`;

// clear-errors goes to the default, plain-words to careful.
const LAW = REVIEWER_LAW.replace('lawcheck: 0.1.0', 'lawcheck: 0.3.0')
  .replace('    context: ["docs/errors.md"]\n', '    context: ["docs/errors.md"]\n  plain-words:\n    why: A message uses plain words.\n    reviewer: careful\n')
  .replace('rules: [no-console, clear-errors]', 'rules: [no-console, clear-errors, plain-words]');

const named = (config = TWO, law = LAW) => ({
  top: (repo: string) => {
    write(repo, CONFIG, config);
    write(repo, '.lawcheck/law.yaml', law);
    write(repo, '.lawcheck/rules/plain-words.md', 'Report a message that uses jargon.\n');
  },
});

const anthropicFake = <T>(body: (fake: Fake) => Promise<T>) => withFake(body, (request) => anthropic(defaultAnswer(request.prompt)));

async function both(body: (quick: Fake, careful: Fake) => Promise<void>): Promise<void> {
  await withFake((quick) => anthropicFake((careful) => body(quick, careful)));
}

const addresses = (quick: Fake, careful: Fake) => ({
  LAWCHECK_REVIEWER_ENDPOINT_QUICK: quick.url,
  LAWCHECK_REVIEWER_KEY_QUICK: 'quick-key-0123456789',
  LAWCHECK_REVIEWER_ENDPOINT_CAREFUL: careful.url,
  LAWCHECK_REVIEWER_KEY_CAREFUL: 'careful-key-0123456789',
});

const review = ['check', '--full', '--base', 'main', '--review'];
const forget = (repo: string) => rmSync(join(repo, '.lawcheck/verdicts'), { force: true });
const calls = (n: number, who: string) => `lawcheck: ${n} reviewer call${n === 1 ? '' : 's'} to ${who}\n`;
const ran = calls(2, 'openai-compatible (quick)') + calls(2, 'anthropic (careful)');

test('test 2640: a config with one reviewer prints what 0.2.0 printed and keeps the keys of its verdicts', async () => {
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, F_PATH, F);
      const env = { LAWCHECK_REVIEWER_ENDPOINT: fake.url };
      const result = await lawcheck(r, ['check', '--base', 'main', '--review'], env, { expect: { stderr: calls(1, 'openai-compatible') } });
      assert.equal(result.stdout, SECOND);
      assert.equal(JSON.parse(read(r, `.lawcheck/.local/failures/${KEY_F}.json`)).rule, 'clear-errors');
    });
  });
});

test('test 2641: each rule reaches the reviewer it names, with its own address, key and model, and the default takes the rest', async () => {
  await both(async (quick, careful) => {
    await withR(async (r) => {
      const result = await lawcheck(r, review, addresses(quick, careful), { expect: { stderr: ran } });
      assert.equal(result.code, 0, result.stdout);
      assert.equal(quick.requests.length, 2);
      assert.equal(careful.requests.length, 2);
      for (const request of quick.requests) {
        assert.equal(request.path, '/v1/chat/completions');
        assert.equal(request.json.model, 'quick-model');
        assert.equal(request.headers.authorization, 'Bearer quick-key-0123456789');
        assert.ok(request.prompt.includes('An error a caller sees'));
      }
      for (const request of careful.requests) {
        assert.equal(request.path, '/v1/messages');
        assert.equal(request.json.model, 'careful-model');
        assert.equal(request.headers['x-api-key'], 'careful-key-0123456789');
        assert.ok(request.prompt.includes('A message uses plain words.'));
      }
    }, named());
  });
});

const REFUSED: [string, string, Record<string, string>, string][] = [
  ['reviewer and reviewers', `reviewer:\n  provider: ollama\n  model: m\n${TWO}`, {}, "'reviewer' and 'reviewers' do not go together; ask the user to keep one of them"],
  ['default_reviewer alone', 'default_reviewer: quick\n', {}, "'default_reviewer' goes with 'reviewers', and the file has none"],
  ['max_calls alone', 'max_calls: 3\n', {}, "'max_calls' goes with 'reviewers', and the file has none; ask the user to take it out, since with one reviewer the file takes reviewer.max_calls"],
  ['two names and no default', TWO.replace('default_reviewer: quick\n', ''), {}, "'default_reviewer' is required with two or more reviewers"],
  ['a default that is no name', TWO.replace('default_reviewer: quick', 'default_reviewer: quik'), {}, "default_reviewer takes one of quick, careful, not 'quik' (did you mean 'quick'?)"],
  ['max_calls inside a name', TWO.replace('quick-model', 'quick-model\n    max_calls: 3'), {}, 'reviewers.quick.max_calls is not read: the reviewers share one limit; ask the user to write max_calls at the top of the file'],
  ['a name with no provider', 'reviewers:\n  quick:\n    model: m\n', {}, "the reviewer 'quick' has no provider; ask the user to set reviewers.quick.provider"],
  ['a name that is not kebab-case', 'reviewers:\n  Quick_One:\n    provider: ollama\n    model: m\n', {}, "the reviewer name 'Quick_One' is not kebab-case"],
  ['one plain address for two services', TWO, { LAWCHECK_REVIEWER_ENDPOINT: 'http://127.0.0.1:1' }, 'LAWCHECK_REVIEWER_ENDPOINT gives one address, and quick (openai-compatible) and careful (anthropic) call different services; set LAWCHECK_REVIEWER_ENDPOINT_QUICK or LAWCHECK_REVIEWER_ENDPOINT_CAREFUL instead'],
  ['one model for two providers', TWO, { LAWCHECK_REVIEWER_MODEL: 'm' }, 'LAWCHECK_REVIEWER_MODEL gives one model, and the reviewers quick and careful have different providers; ask the user to set LAWCHECK_REVIEWER_PROVIDER too'],
];

test('test 2642: each wrong shape of reviewers is config-invalid and says what to change', async () => {
  await withR(async (r) => {
    for (const [what, config, env, message] of REFUSED) {
      write(r, CONFIG, config);
      const result = await lawcheck(r, ['check', '--base', 'main'], env);
      assert.equal(result.code, 2, what);
      assert.ok(result.stdout.includes(message), `${what}: ${result.stdout}`);
    }
    write(r, CONFIG, TWO);
    for (const [local, message] of [
      ['default_reviewer: careful\n', 'default_reviewer is not read from .lawcheck/config.local.yaml'],
      ['reviewers:\n  other:\n    provider: ollama\n    model: m\n', "changes the reviewer 'other', and .lawcheck/config.yaml has no such name"],
    ] as const) {
      write(r, LOCAL, local);
      const result = await lawcheck(r, ['check', '--base', 'main']);
      assert.ok(result.stdout.includes(message), result.stdout);
      assert.equal(result.code, 2);
    }
  }, named());
});

test('test 2643: a rule that names no reviewer of the config stops check without --review, and a script rule takes none', async () => {
  await withR(async (r) => {
    write(r, '.lawcheck/law.yaml', LAW.replace('reviewer: careful', 'reviewer: carefull'));
    const typo = await lawcheck(r, ['check', '--base', 'main']);
    assert.equal(typo.code, 2);
    assert.match(typo.stdout, /\.lawcheck\/law\.yaml:\d+ {2}error\[law-invalid\] {2}the rule 'plain-words' names the reviewer 'carefull', and \.lawcheck\/config\.yaml has no such name \(did you mean 'careful'\?\)/);
    assert.ok(typo.stdout.includes('next: ask the user to name the reviewer under reviewers in .lawcheck/config.yaml, or to correct the rule, then run lawcheck check'), typo.stdout);

    write(r, '.lawcheck/law.yaml', LAW);
    write(r, CONFIG, 'reviewer:\n  provider: ollama\n  model: m\n');
    const none = await lawcheck(r, ['check', '--base', 'main']);
    assert.ok(none.stdout.includes("names the reviewer 'careful', and .lawcheck/config.yaml names no reviewers"), none.stdout);

    write(r, CONFIG, TWO);
    write(r, '.lawcheck/law.yaml', LAW.replace('TODO without an issue number gets forgotten.\n', 'TODO without an issue number gets forgotten.\n    reviewer: careful\n'));
    const script = await lawcheck(r, ['check', '--base', 'main']);
    assert.ok(script.stdout.includes("the script rule 'no-todo' takes no 'reviewer'; only a reviewer rule does"), script.stdout);
  }, named());
});

test('test 2644: another model or default keeps every pass, and another name on a rule asks again', async () => {
  await both(async (quick, careful) => {
    await withR(async (r) => {
      const env = addresses(quick, careful);
      await lawcheck(r, review, env, { expect: { stderr: ran } });
      write(r, CONFIG, TWO.replace('quick-model', 'other-model').replace('default_reviewer: quick', 'default_reviewer: careful'));
      const kept = await lawcheck(r, review, env);
      assert.equal(kept.code, 0, kept.stdout);
      assert.equal(quick.requests.length + careful.requests.length, 4);

      write(r, CONFIG, TWO);
      write(r, '.lawcheck/law.yaml', LAW.replace('context: ["docs/errors.md"]\n', 'context: ["docs/errors.md"]\n    reviewer: quick\n'));
      const changed = await lawcheck(r, review, env, { expect: { stderr: calls(2, 'openai-compatible (quick)') } });
      assert.equal(changed.code, 0, changed.stdout);
      assert.equal(quick.requests.length, 4);
      assert.ok(changed.stdout.includes('gives the rule clear-errors to the reviewer quick'), changed.stdout);
    }, named());
  });
});

test('test 2645: the limit of calls is one for all reviewers, and a call sent again takes none of another', async () => {
  await both(async (quick, careful) => {
    await withR(async (r) => {
      const env = addresses(quick, careful);
      write(r, CONFIG, `${TWO}max_calls: 3\n`);
      const over = await lawcheck(r, review, env);
      assert.equal(over.code, 2);
      assert.ok(over.stdout.includes('this run needs 4 reviewer calls and may send 3'), over.stdout);
      assert.ok(over.stdout.includes('ask the user to raise max_calls in .lawcheck/config.yaml'), over.stdout);
      assert.equal(quick.requests.length + careful.requests.length, 0);

      write(r, CONFIG, `${TWO}max_calls: 4\n`);
      quick.respond = () => ({ close: true });
      const stopped = await lawcheck(r, review, env, { expect: { stderr: ran } });
      assert.equal(stopped.code, 2);
      assert.equal(careful.requests.length, 0);
      // The failed reviewer ends the run, so a call sent again may use what the next one would have had, and never more than the limit.
      assert.ok(quick.requests.length <= 4, String(quick.requests.length));

      quick.respond = (request) => openai(defaultAnswer(request.prompt));
      careful.respond = () => ({ close: true });
      const sent = quick.requests.length;
      forget(r);
      await lawcheck(r, review, env, { expect: { stderr: ran } });
      assert.ok(quick.requests.length - sent + careful.requests.length <= 4);

      // An answer that is no verdict is asked again only while the limit of the whole run has room.
      careful.respond = () => anthropic('no verdict');
      const made = quick.requests.length + careful.requests.length;
      forget(r);
      const full = await lawcheck(r, review, env, { expect: { stderr: ran } });
      assert.equal(full.code, 2, full.stdout);
      assert.equal(quick.requests.length + careful.requests.length - made, 4);
    }, named());
  });
});

test('test 2646: one reviewer of this machine, or a variable, stands over every name, and a local name changes one', async () => {
  await both(async (quick, careful) => {
    await withR(async (r) => {
      write(r, LOCAL, 'reviewers:\n  careful:\n    model: local-model\n');
      await lawcheck(r, review, addresses(quick, careful), { expect: { stderr: ran } });
      assert.equal(careful.requests[0]!.json.model, 'local-model');
      assert.equal(quick.requests[0]!.json.model, 'quick-model');

      const one = { LAWCHECK_REVIEWER_PROVIDER: 'openai-compatible', LAWCHECK_REVIEWER_MODEL: 'env-model', LAWCHECK_REVIEWER_ENDPOINT: quick.url, LAWCHECK_REVIEWER_KEY: 'plain-key-0123456789' };
      const before = quick.requests.length;
      const all = calls(2, 'openai-compatible (quick)') + calls(2, 'openai-compatible (careful)');
      forget(r);
      await lawcheck(r, review, one, { expect: { stderr: all } });
      assert.equal(quick.requests.length - before, 4);
      for (const request of quick.requests.slice(before)) {
        assert.equal(request.json.model, 'env-model');
        assert.equal(request.headers.authorization, 'Bearer plain-key-0123456789');
      }

      write(r, LOCAL, `reviewer:\n  provider: openai-compatible\n  model: own-model\n`);
      forget(r);
      const local = await lawcheck(r, review, { LAWCHECK_REVIEWER_ENDPOINT: quick.url }, { expect: { stderr: all } });
      assert.equal(local.code, 0, local.stdout);
      assert.equal(quick.requests.at(-1)!.json.model, 'own-model');
    }, named());
  });
});

test('test 2647: the key and the address of one reviewer reach no other, and no key is shown or given to a program', async () => {
  await both(async (quick, careful) => {
    await withR(async (r) => {
      // The plain key would go to two services, so neither gets it.
      const env = { LAWCHECK_REVIEWER_ENDPOINT_QUICK: quick.url, LAWCHECK_REVIEWER_ENDPOINT_CAREFUL: careful.url, LAWCHECK_REVIEWER_KEY: 'plain-key-0123456789' };
      const refused = await lawcheck(r, review, env);
      assert.equal(refused.code, 2);
      assert.ok(refused.stdout.includes('set LAWCHECK_REVIEWER_KEY_CAREFUL'), refused.stdout);
      assert.equal(quick.requests.length + careful.requests.length, 0);

      // With a key of its own for careful, the plain key serves quick alone.
      await lawcheck(r, review, { ...env, LAWCHECK_REVIEWER_KEY_CAREFUL: 'careful-key-0123456789' }, { expect: { stderr: ran } });
      for (const request of quick.requests) assert.equal(request.headers.authorization, 'Bearer plain-key-0123456789');
      for (const request of careful.requests) assert.equal(request.headers['x-api-key'], 'careful-key-0123456789');

      // A service's own variable goes to its own address and never to the other's.
      const own = { LAWCHECK_REVIEWER_ENDPOINT_QUICK: quick.url, ANTHROPIC_API_KEY: 'own-key-0123456789', LAWCHECK_REVIEWER_KEY_QUICK: 'quick-key-0123456789' };
      const doctor = await lawcheck(r, ['doctor'], own);
      assert.ok(!doctor.stdout.includes('quick-key'), doctor.stdout);
      assert.ok(quick.requests.every((request) => request.headers.authorization !== 'Bearer own-key-0123456789'));

      // A reply that repeats the key is hidden.
      careful.respond = () => ({ status: 401, body: JSON.stringify({ error: { message: 'bad key careful-key-0123456789' } }) });
      forget(r);
      const echoed = await lawcheck(r, review, addresses(quick, careful), { expect: { stderr: ran } });
      assert.ok(!echoed.stdout.includes('careful-key-0123456789'), echoed.stdout);
      assert.ok(echoed.stdout.includes('check the key in LAWCHECK_REVIEWER_KEY_CAREFUL'), echoed.stdout);
    }, named());
  });

  await withR(async (r, dir) => {
    const record = join(dir, 'claude.json');
    fakeWrites(dir, ['claude.json']);
    const env = {
      PATH: pathWith(writeFakeClaude(join(dir, 'bin'))),
      FAKE_CLAUDE_RECORD: record,
      LAWCHECK_REVIEWER_KEY_QUICK: 'quick-key-0123456789',
      LAWCHECK_REVIEWER_ENDPOINT_QUICK: 'http://127.0.0.1:1',
    };
    const asked = await lawcheck(r, review, env, { expect: { stderr: calls(4, 'claude-code (quick)') } });
    assert.equal(asked.code, 0, asked.stdout);
    const started = JSON.parse(readFileSync(record, 'utf8')).env as Record<string, string>;
    assert.equal(started.LAWCHECK_REVIEWER_KEY_QUICK, undefined);
    assert.equal(started.LAWCHECK_REVIEWER_ENDPOINT_QUICK, undefined);
  }, named('reviewers:\n  quick:\n    provider: claude-code\n  careful:\n    provider: claude-code\ndefault_reviewer: quick\n', LAW.replace('reviewer: careful', 'reviewer: quick')));
});

test('test 2648: doctor names every reviewer and, with --reviewer, calls each name in use once and no other', async () => {
  await both(async (quick, careful) => {
    await withFake(async (spare) => {
      await withR(async (r) => {
        const env = { ...addresses(quick, careful), LAWCHECK_REVIEWER_ENDPOINT_SPARE: spare.url };
        const plain = await lawcheck(r, ['doctor'], env);
        assert.ok(plain.stdout.includes('ok  config  3 reviewers: quick openai-compatible, model quick-model (default); careful anthropic, model careful-model; spare openai-compatible, model spare-model; memory'), plain.stdout);
        assert.ok(plain.stdout.includes('2 reviewer rules; quick: openai-compatible can be called; careful: anthropic can be called (lawcheck doctor --reviewer makes one call to each)'), plain.stdout);
        const answered = await lawcheck(r, ['doctor', '--reviewer'], env);
        assert.equal(quick.requests.length, 1);
        assert.equal(careful.requests.length, 1);
        assert.equal(spare.requests.length, 0);
        assert.ok(answered.stdout.includes('quick: openai-compatible answered'), answered.stdout);
        const down = await lawcheck(r, ['doctor'], { LAWCHECK_REVIEWER_ENDPOINT_QUICK: quick.url });
        assert.ok(down.stdout.includes('careful: anthropic cannot be called'), down.stdout);
      }, named(TWO.replace('default_reviewer', '  spare:\n    provider: openai-compatible\n    model: spare-model\n\ndefault_reviewer')));
    });
  });
});

test('test 2649: try asks the reviewer of its rule, and explain names it', async () => {
  await both(async (quick, careful) => {
    await withR(async (r) => {
      const env = addresses(quick, careful);
      await lawcheck(r, ['try', 'plain-words', 'src/core/price.ts'], env, { expect: { stderr: calls(1, 'anthropic (careful)') } });
      assert.equal(careful.requests.length, 1);
      assert.equal(quick.requests.length, 0);
      await lawcheck(r, ['try', 'clear-errors', 'src/core/price.ts'], env, { expect: { stderr: calls(1, 'openai-compatible (quick)') } });
      assert.equal(quick.requests.length, 1);
      const careFul = await lawcheck(r, ['explain', '--rule', 'plain-words'], env);
      assert.ok(careFul.stdout.includes('judged by:  reviewer careful: anthropic, model careful-model'), careFul.stdout);
      const fallback = await lawcheck(r, ['explain', '--rule', 'clear-errors'], env);
      assert.ok(fallback.stdout.includes('judged by:  reviewer quick: openai-compatible, model quick-model'), fallback.stdout);
      const asJson = JSON.parse((await lawcheck(r, ['explain', '--rule', 'plain-words', '--json'], env)).stdout);
      assert.equal(asJson.reviewer.name, 'careful');
      const usesOfRule = await lawcheck(r, ['explain', 'src/core/price.ts', '--uses', '--rule', 'plain-words'], env);
      assert.ok(usesOfRule.stdout.includes('explain --uses takes the path of one file') && !usesOfRule.stdout.includes('--tree'), usesOfRule.stdout);
    }, named());
  });
});

test("test 2650: under --law-from the names are the commit's, and a local name that commit does not hold is passed over", async () => {
  await withR(async (r) => {
    write(r, CONFIG, TWO.replace('default_reviewer', '  later:\n    provider: ollama\n    model: m\ndefault_reviewer'));
    write(r, LOCAL, 'reviewers:\n  later:\n    model: local\n');
    const work = await lawcheck(r, ['check', '--base', 'main']);
    assert.ok(!work.stdout.includes('config-invalid'), work.stdout);
    const from = await lawcheck(r, ['check', '--base', 'main', '--law-from', 'main']);
    assert.ok(!from.stdout.includes('config-invalid'), from.stdout);
  }, named());
});

test('test 2651: a law that says an older number and names a reviewer is told to raise it', async () => {
  await withR(async (r) => {
    const result = await lawcheck(r, ['check', '--base', 'main']);
    assert.ok(result.stdout.includes("the key 'reviewer'"), result.stdout);
  }, named(TWO, LAW.replace('lawcheck: 0.3.0', 'lawcheck: 0.2.0')));
});

test("test 2652: under --law-from the machine's limit for all names holds over a commit with one reviewer", async () => {
  await withFake(async (fake) => {
    await withR(async (r) => {
      write(r, LOCAL, 'max_calls: 1\n');
      const env = { LAWCHECK_REVIEWER_ENDPOINT: fake.url };
      const result = await lawcheck(r, [...review, '--law-from', 'main'], env);
      assert.ok(result.stdout.includes('this run needs 2 reviewer calls and may send 1'), result.stdout);
      assert.equal(fake.requests.length, 0);
    });
  });
});

test('test 2653: two names of one provider at two addresses are two places, so the plain key goes to neither', async () => {
  const config = TWO.replace('provider: anthropic', 'provider: openai-compatible');
  await withFake((quick) => withFake(async (careful) => {
    await withR(async (r) => {
      const env = { LAWCHECK_REVIEWER_ENDPOINT_QUICK: quick.url, LAWCHECK_REVIEWER_ENDPOINT_CAREFUL: careful.url, LAWCHECK_REVIEWER_KEY: 'plain-key-0123456789' };
      const result = await lawcheck(r, review, env, { expect: { stderr: calls(2, 'openai-compatible (quick)') + calls(2, 'openai-compatible (careful)') } });
      assert.equal(result.code, 0, result.stdout);
      const sent = [...quick.requests, ...careful.requests];
      assert.equal(sent.length, 4);
      assert.deepEqual(sent.map((request) => request.headers.authorization), [undefined, undefined, undefined, undefined]);
    }, named(config));
  }));
});
