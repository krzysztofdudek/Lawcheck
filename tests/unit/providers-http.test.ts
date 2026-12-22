import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { cause, noAnswer, post as sendTo } from '../../dist/adapters/providers/http.js';
import { hide } from '../../dist/keys.js';

type Where = { base?: string; keyName?: string | null; seconds?: number };
const post = (url: string, headers: Record<string, string>, body: unknown, { timeoutSeconds, where = {} }: { timeoutSeconds: number; where?: Where }) => sendTo({ url, headers, body }, { timeoutSeconds, hide, ...where });

async function serve(handler: Parameters<typeof createServer>[1], body: (url: string) => Promise<void>) {
  const server = createServer(handler);
  const sockets = new Set<import('node:net').Socket>();
  server.on('connection', (socket) => sockets.add(socket));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', () => done()));
  try {
    await body(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((done) => server.close(done));
  }
}

test('reviewer-slice §6: a 2xx JSON body is returned as it came', async () => {
  await serve((req, res) => {
    let text = '';
    req.on('data', (c) => (text += c)).on('end', () => res.end(JSON.stringify({ got: JSON.parse(text), type: req.headers['content-type'], extra: req.headers['x-extra'] })));
  }, async (url) => {
    assert.deepEqual(await post(url, { 'x-extra': 'y' }, { a: 1 }, { timeoutSeconds: 5 }), { body: { got: { a: 1 }, type: 'application/json', extra: 'y' } });
  });
});

test('test 403: statuses, a body that is no JSON, a redirect and an error message', async () => {
  await serve((req, res) => {
    if (req.url === '/429') return res.writeHead(429).end();
    if (req.url === '/401') return res.writeHead(401).end(JSON.stringify({ error: { message: 'bad key\nsecond line' } }));
    if (req.url === '/403') return res.writeHead(403).end(JSON.stringify({ error: { message: 'y'.repeat(300) } }));
    if (req.url === '/404') return res.writeHead(404).end(JSON.stringify({ error: "model 'm' not found\nsecond line" }));
    if (req.url === '/400') return res.writeHead(400).end(JSON.stringify({ error: '  ' }));
    if (req.url === '/307') return res.writeHead(307, { location: '/elsewhere' }).end();
    if (req.url === '/html') return res.end('<html></html>');
    res.writeHead(500).end('{}');
  }, async (url) => {
    assert.deepEqual(await post(`${url}/429`, {}, {}, { timeoutSeconds: 5 }), { failure: 'HTTP 429 Too Many Requests', resend: 'after-2s', fix: "wait until the provider's rate limit allows another call" });
    const denied = await post(`${url}/401`, {}, {}, { timeoutSeconds: 5 });
    assert.ok('failure' in denied && denied.failure.startsWith('HTTP 401 Unauthorized: bad key') && !denied.failure.includes('second'));
    assert.deepEqual(await post(`${url}/403`, {}, {}, { timeoutSeconds: 5, where: { keyName: 'OPENAI_API_KEY' } }), { failure: `HTTP 403 Forbidden: ${'y'.repeat(200)}`, resend: false, fix: 'check the key in OPENAI_API_KEY' });
    assert.deepEqual(await post(`${url}/404`, {}, {}, { timeoutSeconds: 5, where: { base: 'B' } }), { failure: "HTTP 404 Not Found: model 'm' not found", resend: false, fix: 'ask the user to check reviewer.model in .lawcheck/config.yaml' });
    assert.deepEqual(await post(`${url}/400`, {}, {}, { timeoutSeconds: 5, where: { base: 'B' } }), { failure: 'HTTP 400 Bad Request', resend: false, fix: "the reply above is the provider's own; when it does not say what to change, ask the user" });
    assert.deepEqual(await post(`${url}/307`, {}, {}, { timeoutSeconds: 5 }), { failure: 'HTTP 307 Temporary Redirect', resend: false, fix: 'set LAWCHECK_REVIEWER_ENDPOINT to the address that answers without a redirect' });
    assert.deepEqual(await post(`${url}/500`, {}, {}, { timeoutSeconds: 5, where: { base: 'B' } }), { failure: 'HTTP 500 Internal Server Error', resend: false, fix: 'wait until the reviewer at B works again' });
    const keyless = await post(`${url}/401`, {}, {}, { timeoutSeconds: 5, where: { base: 'B', keyName: null } });
    assert.ok('failure' in keyless && keyless.fix === 'the server at B wants a key, which this provider never sends; ask the user to set reviewer.provider in .lawcheck/config.yaml to openai-compatible and LAWCHECK_REVIEWER_KEY to the key');
    const html = await post(`${url}/html`, {}, {}, { timeoutSeconds: 5 });
    assert.ok('failure' in html && html.resend === false);
  });
});

test('test 403: a request that cannot be sent names the cause of its failure', async () => {
  assert.deepEqual(await post('http://127.0.0.1:9/v1/chat/completions', {}, {}, { timeoutSeconds: 5, where: { base: 'http://127.0.0.1:9/v1' } }), {
    failure: 'http://127.0.0.1:9/v1 names a port that fetch refuses to call (bad port)',
    resend: 'at-once',
    fix: 'check the network of this machine: http://127.0.0.1:9/v1 cannot be reached',
  });
});

test('test 403: each cause of no answer is a sentence that names the address', () => {
  assert.equal(noAnswer('ECONNREFUSED', 'http://h:1/v1'), 'nothing answers at http://h:1/v1: the connection was refused (ECONNREFUSED)');
  assert.equal(noAnswer('ENOTFOUND', 'http://h:1/v1'), 'the host of http://h:1/v1 is not found (ENOTFOUND)');
  assert.equal(noAnswer('EHOSTUNREACH', 'http://h:1/v1'), 'http://h:1/v1 cannot be reached from this machine (EHOSTUNREACH)');
  assert.equal(noAnswer('ECONNRESET', 'http://h:1/v1'), 'the connection to http://h:1/v1 ended before the reply did (ECONNRESET)');
  assert.equal(noAnswer('EPROTO', 'http://h:1/v1'), 'the connection to http://h:1/v1 gave no answer (EPROTO)');
});

test('test 403: a reply over 4 MiB is not read', async () => {
  await serve((_req, res) => {
    res.end(JSON.stringify({ choices: [{ message: { content: 'x'.repeat(4 * 1024 * 1024) } }] }));
  }, async (url) => {
    assert.deepEqual(await post(`${url}/big`, {}, {}, { timeoutSeconds: 5, where: { base: 'B' } }), { failure: 'the reply holds more than 4 MiB, so it is not read', resend: false, fix: "check that B is the address of the provider's API" });
  });
});

test('test 403: what a connection that gave no answer names', () => {
  assert.equal(cause(Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1'), { code: 'ECONNREFUSED' }) })), 'ECONNREFUSED');
  assert.equal(cause(Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('bad port\nmore'), { code: 'bad-port' }) })), 'bad port');
  assert.equal(cause(Object.assign(new TypeError('fetch failed'), { cause: new Error('') })), 'fetch failed');
  assert.equal(cause(new TypeError('the socket closed\nmore')), 'the socket closed');
  assert.equal(cause(new TypeError('')), 'an unknown error');
  assert.equal(cause(Object.assign(new TypeError(''), { cause: {} })), 'an unknown error');
  assert.equal(cause(new Error('x'.repeat(300))), 'x'.repeat(200));
});

test('test 403: no answer: at once for a dropped connection, never after a timeout', async () => {
  await serve((req) => {
    if (req.url === '/drop') req.socket.destroy();
  }, async (url) => {
    const dropped = await post(`${url}/drop`, {}, {}, { timeoutSeconds: 5 });
    assert.ok('failure' in dropped && dropped.resend === 'at-once');
    const started = Date.now();
    const slow = await post(`${url}/hang`, {}, {}, { timeoutSeconds: 1 });
    assert.ok('failure' in slow && slow.resend === false && /1 seconds/.test(slow.failure));
    assert.ok(Date.now() - started < 3000);
    const short = Date.now();
    const left = await post(`${url}/hang`, {}, {}, { timeoutSeconds: 30, where: { seconds: 0.3 } });
    assert.ok('failure' in left && left.failure === 'the reviewer gave no answer within 30 seconds', JSON.stringify(left));
    assert.ok(Date.now() - short < 2000);
  });
});

test('reviewer-slice §6: post refuses, before any request, an address with a user or a password and a header a request cannot carry, and quotes neither', async () => {
  for (const url of ['http://user:s3cr3t@127.0.0.1:9/v1/chat/completions', 'http://s3cr3t@127.0.0.1:9/v1', 'http://:s3cr3t@127.0.0.1:9/v1']) {
    const failed = await post(url, {}, {}, { timeoutSeconds: 5 });
    assert.deepEqual(failed, { failure: 'the address of the reviewer holds a user or a password, so no request is sent', resend: false, fix: 'take the user and the password out of LAWCHECK_REVIEWER_ENDPOINT, and set LAWCHECK_REVIEWER_KEY to the key' }, url);
  }
  for (const value of ['Bearer se\ncret-s3cr3t', 'Bearer se\rcret-s3cr3t', 'Bearer se\tcret-s3cr3t', 'Bearer słcr3t', 'Bearer s\u0001cr3t']) {
    const failed = await post('http://127.0.0.1:9/v1', { authorization: value }, {}, { timeoutSeconds: 5 });
    assert.deepEqual(failed, { failure: 'a header of the request holds a character a header cannot carry, so no request is sent', resend: false, fix: 'set LAWCHECK_REVIEWER_KEY to the key alone, with no space or line break' }, JSON.stringify(value));
  }
});

test("test 1760: a status names LAWCHECK_REVIEWER_ENDPOINT only when the variable gave the address, and any other status leaves the reply to say what to change", async () => {
  await serve((req, res) => res.writeHead(Number(req.url!.slice(1))).end('{}'), async (url) => {
    const fixOf = async (status: number, fromVariable: boolean) => {
      const posted = await post(`${url}/${status}`, {}, {}, { timeoutSeconds: 5, where: { base: 'B', fromVariable } });
      assert.ok('failure' in posted);
      return posted.fix;
    };
    assert.equal(await fixOf(404, true), 'check LAWCHECK_REVIEWER_ENDPOINT, B; when the address is right, ask the user to check reviewer.model in .lawcheck/config.yaml');
    assert.equal(await fixOf(404, false), 'ask the user to check reviewer.model in .lawcheck/config.yaml');
    assert.equal(await fixOf(422, true), "the reply above is the provider's own; when it does not say what to change, ask the user");
  });
});

test('test 1761: an address that gives no connection asks to start the server at the variable, to check the network for the own address of a provider, and to start Ollama for its own', async () => {
  const fixOf = async (where: { fromVariable?: boolean; keyName?: string | null }) => {
    const posted = await post('http://127.0.0.1:9/v1', {}, {}, { timeoutSeconds: 5, where: { base: 'B', ...where } });
    assert.ok('failure' in posted);
    return posted.fix;
  };
  assert.equal(await fixOf({ fromVariable: true }), 'start the server at B, or correct LAWCHECK_REVIEWER_ENDPOINT');
  assert.equal(await fixOf({}), 'check the network of this machine: B cannot be reached');
  assert.equal(await fixOf({ keyName: null }), 'start the Ollama server at B, or set LAWCHECK_REVIEWER_ENDPOINT to the address where it runs');
});

test('test 1762: a reviewer that gives no answer in time is run once more before the limit is raised, and the fix says the limit it has now', async () => {
  await serve(() => {}, async (url) => {
    const posted = await post(`${url}/hang`, {}, {}, { timeoutSeconds: 1 });
    assert.ok('failure' in posted);
    assert.equal(posted.fix, 'run it once more; when it runs out of time again, ask the user to raise reviewer.timeout (now 1) in .lawcheck/config.yaml');
  });
});

test('test 1765: a bad header of a request with no key name asks to set the key of the reviewer alone', async () => {
  const posted = await post('http://127.0.0.1:9/v1', { a: 'x\ny' }, {}, { timeoutSeconds: 5, where: { keyName: null } });
  assert.ok('failure' in posted);
  assert.equal(posted.fix, 'set LAWCHECK_REVIEWER_KEY to the key alone, with no space or line break');
});

test('test 1761: a refused certificate and a lost connection are not told as an address that cannot be reached', async (t) => {
  const fixOf = async (code: string) => {
    t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code }) })));
    const posted = await post('https://api.example/v1', {}, {}, { timeoutSeconds: 5, where: { base: 'B' } });
    assert.ok('failure' in posted);
    return posted.fix;
  };
  const refused = 'ask the user to check the certificate of B, which this machine does not accept; NODE_EXTRA_CA_CERTS can name the file of a certificate to trust';
  for (const code of ['SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'CERT_HAS_EXPIRED']) assert.equal(await fixOf(code), refused, code);
  assert.equal(await fixOf('ECONNRESET'), 'check the network of this machine: the connection to B was lost');
  assert.equal(await fixOf('ENOTFOUND'), 'check the network of this machine: B cannot be reached');
});
