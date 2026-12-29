import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG } from '../../dist/core/settings/settings.js';
import { endpointOf, ownKey, variable } from '../../dist/adapters/providers/env.js';
import type { ProviderName } from '../../dist/core/settings/settings.js';
import { hide, useKeys } from '../../dist/keys.js';
import { providerOf } from '../../dist/steps/running/provider.js';
import { tools } from '../../dist/thread.js';

const createProvider = (config: Parameters<typeof providerOf>[1], env: Parameters<typeof providerOf>[2]) => providerOf(tools, config, env);

test('test 64: the endpoint: http or https, trailing slashes removed, empty counts as absent', () => {
  assert.equal(endpointOf({}), null);
  assert.equal(endpointOf({ LAWCHECK_REVIEWER_ENDPOINT: '' }), null);
  assert.deepEqual(endpointOf({ LAWCHECK_REVIEWER_ENDPOINT: 'http://127.0.0.1:9/v1/' }), { url: 'http://127.0.0.1:9/v1' });
  assert.deepEqual(endpointOf({ LAWCHECK_REVIEWER_ENDPOINT: 'https://example.com//' }), { url: 'https://example.com' });
  assert.ok('problem' in endpointOf({ LAWCHECK_REVIEWER_ENDPOINT: 'not a url' })!);
  assert.ok('problem' in endpointOf({ LAWCHECK_REVIEWER_ENDPOINT: 'ftp://127.0.0.1/v1' })!);
  const secret = endpointOf({ LAWCHECK_REVIEWER_ENDPOINT: 'http://user:s3cr3t@127.0.0.1:9/v1' })!;
  assert.ok('problem' in secret && /user or a password/.test(secret.problem) && !secret.problem.includes('s3cr3t'));
  assert.ok('problem' in endpointOf({ LAWCHECK_REVIEWER_ENDPOINT: 'http://user@127.0.0.1:9/v1' })!);
  assert.ok('problem' in endpointOf({ LAWCHECK_REVIEWER_ENDPOINT: 'http://h/v1?x=1' })!);
  assert.ok('problem' in endpointOf({ LAWCHECK_REVIEWER_ENDPOINT: 'http://h/v1#top' })!);
  assert.ok('problem' in endpointOf({ LAWCHECK_REVIEWER_ENDPOINT: 'http://h/v1?' })!);
  assert.equal(variable({ A: '' }, 'A'), null);
  assert.equal(variable({ A: 'x' }, 'A'), 'x');
});

test('reviewer-slice §6: the provider is chosen by name, and none without one', () => {
  assert.equal(createProvider(DEFAULT_CONFIG, {}), null);
  for (const name of ['anthropic', 'openai', 'google', 'openai-compatible', 'ollama', 'claude-code', 'codex', 'gemini-cli', 'copilot-cli', 'antigravity-cli'] as const) {
    const provider = createProvider({ ...DEFAULT_CONFIG, provider: name, model: 'm' }, {});
    assert.equal(typeof provider!.ready, 'function');
    assert.equal(typeof provider!.ask, 'function');
  }
});

test('test 404: a key under a provider name goes only to its own address', () => {
  const own = 'https://own.example/v1';
  const keyed = (env: Record<string, string>) => ownKey(env, 'p', own, 'OWN_KEY');
  assert.deepEqual(keyed({ OWN_KEY: 'a', LAWCHECK_REVIEWER_KEY: 'l' }), { key: 'a', problem: null, fix: 'set OWN_KEY to the key alone, with no space or line break', keyName: 'OWN_KEY', base: own, fromVariable: false, keyed: { url: own, key: 'a' } });
  assert.deepEqual(keyed({ LAWCHECK_REVIEWER_KEY: 'l' }).keyed, { url: own, key: 'l' });
  assert.deepEqual(keyed({}), { key: null, problem: 'p needs a key in OWN_KEY or LAWCHECK_REVIEWER_KEY', fix: 'set OWN_KEY to your p key', keyName: 'LAWCHECK_REVIEWER_KEY', base: own, fromVariable: false, keyed: null });
  assert.deepEqual(keyed({ LAWCHECK_REVIEWER_ENDPOINT: 'http://h/v1/', OWN_KEY: 'a' }), {
    key: null,
    problem: 'with LAWCHECK_REVIEWER_ENDPOINT set, p sends LAWCHECK_REVIEWER_KEY alone, and it is not set',
    fix: 'set LAWCHECK_REVIEWER_KEY to the key for http://h/v1, or unset LAWCHECK_REVIEWER_ENDPOINT to call https://own.example/v1 with OWN_KEY',
    keyName: 'LAWCHECK_REVIEWER_KEY',
    base: 'http://h/v1',
    fromVariable: true,
    keyed: null,
  });
  assert.deepEqual(keyed({ LAWCHECK_REVIEWER_ENDPOINT: 'http://h/v1/', OWN_KEY: 'a', LAWCHECK_REVIEWER_KEY: 'l' }).keyed, { url: 'http://h/v1', key: 'l' });
  const wrong = keyed({ LAWCHECK_REVIEWER_ENDPOINT: 'gopher://h', LAWCHECK_REVIEWER_KEY: 'l' });
  assert.deepEqual([wrong.problem, wrong.fix, wrong.keyed], ['LAWCHECK_REVIEWER_ENDPOINT is no http: or https: address', 'set LAWCHECK_REVIEWER_ENDPOINT to an http: or https: address with no user, password, query or fragment', null]);
  const broken = keyed({ OWN_KEY: 'a\nb' });
  assert.deepEqual([broken.problem, broken.fix, broken.keyed], ['OWN_KEY holds a character an HTTP header cannot carry', 'set OWN_KEY to the key alone, with no space or line break', null]);
});

test('R-45: the endpoint says in its own words what is wrong with it, and a trailing # or ? is a fragment or a query', () => {
  const problem = (value: string) => endpointOf({ LAWCHECK_REVIEWER_ENDPOINT: value });
  assert.deepEqual(problem('not a url'), { problem: 'LAWCHECK_REVIEWER_ENDPOINT is no URL' });
  assert.deepEqual(problem('ftp://h/v1'), { problem: 'LAWCHECK_REVIEWER_ENDPOINT is no http: or https: address' });
  const holding = { problem: 'LAWCHECK_REVIEWER_ENDPOINT holds a user or a password; the key goes in LAWCHECK_REVIEWER_KEY' };
  assert.deepEqual(problem('http://user@h/v1'), holding);
  assert.deepEqual(problem('http://:secret@h/v1'), holding);
  const query = { problem: 'LAWCHECK_REVIEWER_ENDPOINT holds a query or a fragment; it takes the base address alone' };
  for (const value of ['http://h/v1?x=1', 'http://h/v1?', 'http://h/v1#top', 'http://h/v1#']) assert.deepEqual(problem(value), query, value);
  assert.deepEqual(problem('https://h/v1/'), { url: 'https://h/v1' });
});

test('R-45: a provider that is created has its keys hidden from then on, and none is created without a name', () => {
  useKeys({});
  assert.equal(hide('error sk-created-key-1234 here'), 'error sk-created-key-1234 here');
  assert.equal(createProvider(DEFAULT_CONFIG, { OPENAI_API_KEY: 'sk-ignored-key-5678' }), null);
  assert.equal(hide('error sk-ignored-key-5678 here'), 'error sk-ignored-key-5678 here');
  const provider = createProvider({ ...DEFAULT_CONFIG, provider: 'openai', model: 'm' }, { OPENAI_API_KEY: 'sk-created-key-1234' });
  assert.deepEqual(provider!.keys, ['sk-created-key-1234']);
  assert.equal(hide('error sk-created-key-1234 here'), 'error [key] here');
  useKeys({});
});

test('test 1763: a provider asked without an address and a key says which is missing, and quotes no key', async () => {
  const failureOf = async (provider: ProviderName, env: Record<string, string>) => {
    const asked = await createProvider({ ...DEFAULT_CONFIG, provider, model: 'm' }, env)!.ask('p');
    assert.ok('failure' in asked);
    return asked.failure;
  };
  assert.equal(await failureOf('anthropic', {}), 'anthropic needs a key in ANTHROPIC_API_KEY or LAWCHECK_REVIEWER_KEY');
  assert.equal(await failureOf('openai', {}), 'openai needs a key in OPENAI_API_KEY or LAWCHECK_REVIEWER_KEY');
  assert.equal(await failureOf('google', {}), 'google needs a key in GOOGLE_API_KEY or LAWCHECK_REVIEWER_KEY');
  assert.equal(await failureOf('openai-compatible', {}), 'openai-compatible needs the address of its endpoint in LAWCHECK_REVIEWER_ENDPOINT');
  for (const provider of ['openai-compatible', 'ollama'] as const) {
    assert.equal(await failureOf(provider, { LAWCHECK_REVIEWER_ENDPOINT: 'gopher://h', LAWCHECK_REVIEWER_KEY: 'secret' }), 'LAWCHECK_REVIEWER_ENDPOINT is no http: or https: address');
  }
});
