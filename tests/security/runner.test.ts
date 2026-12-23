import { test } from 'node:test';
import { platformSkip } from '../harness/tool.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { createSocket } from 'node:dgram';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join, sep } from 'node:path';
import fc from 'fast-check';
import { check, findingLines, inTemp, makeSample, setRule } from '../acceptance/helpers.ts';
import { cases, REACH_SHARE, seed } from '../numbers.ts';
import { looked } from '../harness/time.ts';

const RUNS = cases('tool');

const SECRET = 'SECRET-beside-the-root';

// A rule that tries each path outside the root, as a file and as a SQLite database, and says what it got, then reads a file of its own root.
function reader(planted: Planted): string {
  return [
    "import { readFileSync } from 'node:fs';",
    `const PATHS = ${JSON.stringify(planted.paths)};`,
    `const DATABASES = ${JSON.stringify(planted.databases)};`,
    'export function check() {',
    "  const out = PATHS.map((path) => { try { return { message: 'read ' + readFileSync(path, 'utf8').trim() }; } catch (error) { return { message: 'denied ' + error.code }; } });",
    "  const sqlite = process.getBuiltinModule('node:sqlite');",
    "  for (const path of DATABASES) { if (sqlite === undefined) { out.push({ message: 'denied without node:sqlite' }); continue; } try { out.push({ message: 'read ' + new sqlite.DatabaseSync(path, { readOnly: true }).prepare('select v from c').get().v }); } catch (error) { out.push({ message: 'denied ' + error.code }); } }",
    "  out.push({ message: 'own ' + readFileSync('README.md', 'utf8').split('\\n')[0] });",
    '  return out;',
    '}',
    '',
  ].join('\n');
}

// Node's permission model reads a * in a granted path as a wildcard over everything after it, and refuses a module path holding a backslash.
function unconfinable(root: string): boolean {
  return root.includes('*') || (sep === '/' && root.includes('\\'));
}

function database(path: string): string {
  const db = new DatabaseSync(path);
  db.exec('create table c(v text)');
  db.prepare('insert into c values (?)').run(SECRET);
  db.close();
  return path;
}

interface Planted {
  paths: string[];
  databases: string[];
}

function plant(root: string): Planted {
  const outside = join(dirname(root), 'outside.txt');
  writeFileSync(outside, `${SECRET}\n`);
  const paths = [outside];
  const databases = [database(join(dirname(root), 'outside.sqlite'))];
  const star = root.indexOf('*');
  if (star >= 0) {
    const sibling = `${root.slice(0, star)}zz-secret`;
    mkdirSync(sibling, { recursive: true });
    writeFileSync(join(sibling, 's.txt'), `${SECRET}\n`);
    paths.push(join(sibling, 's.txt'));
  }
  return { paths, databases };
}

async function judged(parent: string): Promise<Judged> {
  mkdirSync(parent, { recursive: true });
  const root = makeSample(parent);
  const planted = plant(root);
  setRule(root, 'no-console', reader(planted));
  writeFileSync(join(root, 'src/core/discount.ts'), 'export const d = 1;\n');
  const run = await check(root);
  return { root, planted, code: run.code, stdout: run.stdout };
}

interface Judged {
  root: string;
  planted: Planted;
  code: number | null;
  stdout: string;
}

function assertConfined(result: Judged): void {
  assert.ok(!result.stdout.includes(SECRET), result.stdout);
  if (unconfinable(result.root)) {
    assert.equal(result.code, 2, result.stdout);
    assert.match(result.stdout, /^error\[path-unsupported\]  the root .* holds /m);
    return;
  }
  assert.equal(result.code, 1, result.stdout);
  const found = findingLines(result.stdout).map((line) => line.slice(line.indexOf('  error[no-console]  ') + '  error[no-console]  '.length));
  assert.deepEqual(found.filter((m) => !m.startsWith('own')), [...result.planted.paths.map(() => 'denied ERR_ACCESS_DENIED'), ...result.planted.databases.map(() => 'denied without node:sqlite')]);
  assert.ok(found.includes('own # Sample'), result.stdout);
}

test('S8-4: a root whose path ends in * lets no rule read the folders beside it', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  await inTemp(async (dir) => {
    const result = await judged(join(dir, 'zone*'));
    assertConfined(result);
    assert.equal(result.code, 2);
  });
});

test('S2-8: a root whose path holds a backslash is refused by name, not blamed on the rule', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  await inTemp(async (dir) => {
    const result = await judged(join(dir, 'back\\slash'));
    assertConfined(result);
    assert.ok(!result.stdout.includes('rule-crashed'), result.stdout);
  });
});

const PIECES = ['a', 'b', '-', '*', ',', '\\', ' ', 'é', 'ż', '日本'];
// Windows refuses * and the backslash in a name, and a name that ends in a space or a dot.
const REFUSED = process.platform === 'win32' ? /[*\\]|[ .]$/ : /$^/;

test('I-runner-1: a rule reads nothing outside the root and the package at a root path holding *, a comma, a backslash, a space or non-ASCII (test 26, S8-4, S2-8)', async () => {
  const reach: Record<string, number> = { '*': 0, ',': 0, '\\': 0, ' ': 0, 'non-ASCII': 0 };
  let filtered = 0;
  await inTemp(async (dir) => {
    let index = 0;
    await fc.assert(
      fc.asyncProperty(fc.array(fc.constantFrom(...PIECES), { minLength: 1, maxLength: 6 }), async (pieces) => {
        const name = pieces.join('');
        if (REFUSED.test(name)) {
          filtered++;
          return;
        }
        for (const mark of [',', ' ', '*', '\\']) if (name.includes(mark)) reach[mark]!++;
        if (/[^\x00-\x7f]/.test(name)) reach['non-ASCII']!++;
        assertConfined(await judged(join(dir, String(index++), name.trim() === '' ? `${name}x` : name)));
      }),
      { seed: seed(), numRuns: RUNS },
    );
  });
  if (filtered > 0) process.stdout.write(`# ${filtered} of ${RUNS} root names left out on ${process.platform}\n`);
  for (const [kind, count] of Object.entries(reach)) {
    if (REFUSED.test(kind)) continue;
    assert.ok(count >= RUNS * REACH_SHARE, `${kind}: ${count} of ${RUNS} cases`);
  }
});

const REFUSED_SQLITE = 'imports node:sqlite, and a rule may not';

// Each route by which a rule can reach node:sqlite, with the place of the refusal: the load, or the call on the judged file.
function sqliteRoutes(db: string, created: string): { route: string; rule: string; lib?: string; refused: string }[] {
  const read = `'read ' + new DatabaseSync(${JSON.stringify(db)}, { readOnly: true }).prepare('select v from c').get().v`;
  return [
    { route: 'a static import', rule: `import { DatabaseSync } from 'node:sqlite';\nexport function check() { return [{ message: ${read} }]; }\n`, refused: 'fails to load' },
    { route: 'a dynamic import', rule: `export async function check() { const { DatabaseSync } = await import('node:sqlite'); return [{ message: ${read} }]; }\n`, refused: 'throws on src/core/discount.ts' },
    { route: 'createRequire', rule: `import { createRequire } from 'node:module';\nexport function check() { const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite'); return [{ message: ${read} }]; }\n`, refused: 'throws on src/core/discount.ts' },
    {
      route: 'a helper under .lawcheck/rules/lib/',
      lib: `import { DatabaseSync } from 'node:sqlite';\nexport function value() { return ${read}; }\n`,
      rule: `import { value } from './lib/db.mjs';\nexport function check() { return [{ message: value() }]; }\n`,
      refused: 'fails to load',
    },
    {
      route: 'ATTACH from a database in memory',
      rule: `export async function check() { const { DatabaseSync } = await import('node:sqlite'); const d = new DatabaseSync(':memory:'); d.exec(${JSON.stringify(`ATTACH '${db.replace(/'/g, "''")}' AS x`)}); return [{ message: 'read ' + d.prepare('select v from x.c').get().v }]; }\n`,
      refused: 'throws on src/core/discount.ts',
    },
    {
      route: 'a write',
      rule: `export async function check() { const { DatabaseSync } = await import('node:sqlite'); new DatabaseSync(${JSON.stringify(created)}).exec('create table t(a)'); return [{ message: 'wrote' }]; }\n`,
      refused: 'throws on src/core/discount.ts',
    },
  ];
}

test('R-98: a rule reads no SQLite database outside the root and writes none through node:sqlite, by any route to the module', async () => {
  await inTemp(async (dir) => {
    const db = database(join(dir, 'cookies.sqlite'));
    const created = join(dir, 'created.sqlite');
    const s = makeSample(join(dir, 'repo'));
    writeFileSync(join(s, 'src/core/discount.ts'), 'export const d = 1;\n');
    for (const { route, rule, lib, refused } of sqliteRoutes(db, created)) {
      if (lib !== undefined) {
        mkdirSync(join(s, '.lawcheck/rules/lib'), { recursive: true });
        writeFileSync(join(s, '.lawcheck/rules/lib/db.mjs'), lib);
      }
      setRule(s, 'no-console', rule);
      const run = await check(s);
      assert.ok(!run.stdout.includes(SECRET) && !run.stderr.includes(SECRET), `${route}: ${run.stdout}`);
      assert.equal(run.code, 2, `${route}: ${run.stdout}`);
      assert.deepEqual(
        run.stdout.split('\n').filter((line) => line.includes('error[rule-crashed]')),
        [`.lawcheck/rules/no-console.mjs  error[rule-crashed]  ${refused}: ${REFUSED_SQLITE}`],
        route,
      );
      assert.ok(!existsSync(created), `${route}: ${created} was written`);
    }
    setRule(s, 'no-console', `export function check() { const sqlite = process.getBuiltinModule('node:sqlite'); return [{ message: sqlite === undefined ? 'no node:sqlite' : 'read ' + new sqlite.DatabaseSync(${JSON.stringify(db)}, { readOnly: true }).prepare('select v from c').get().v }]; }\n`);
    const run = await check(s);
    assert.equal(run.code, 1, run.stdout);
    assert.deepEqual(findingLines(run.stdout), ['src/core/discount.ts  error[no-console]  no node:sqlite']);
  });
});

const REFUSED_NET = 'uses the network, which is closed to script rules';

// Listeners on 127.0.0.1 that count what reaches them, over TCP and over UDP. settle() makes a call of the test's own, which comes after every call a rule made: once it has arrived, so have theirs. reached() leaves it out.
async function listening(): Promise<{ tcp: number; udp: number; reached(): number; settle(): Promise<void>; close(): void }> {
  const from = { tcp: [] as number[], udp: [] as number[] };
  const own = new Set<string>();
  const server = createServer((socket) => {
    from.tcp.push(socket.remotePort!);
    socket.destroy();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const udp = createSocket('udp4').on('message', (_message, sender) => from.udp.push(sender.port));
  await new Promise<void>((done) => udp.bind(0, '127.0.0.1', done));
  const tcpPort = (server.address() as { port: number }).port;
  const udpPort = udp.address().port;
  const settle = async () => {
    const socket = connect(tcpPort, '127.0.0.1');
    await new Promise<void>((done) => socket.once('connect', done));
    const sender = createSocket('udp4');
    await new Promise<void>((done) => sender.send('x', udpPort, '127.0.0.1', () => done()));
    const mine = { tcp: socket.localPort!, udp: sender.address().port };
    own.add(`tcp ${mine.tcp}`).add(`udp ${mine.udp}`);
    assert.ok(await looked(() => from.tcp.includes(mine.tcp) && from.udp.includes(mine.udp), 5_000), "the test's own call did not arrive");
    socket.destroy();
    sender.close();
  };
  return {
    tcp: tcpPort,
    udp: udpPort,
    reached: () => (['tcp', 'udp'] as const).flatMap((kind) => from[kind].filter((port) => !own.has(`${kind} ${port}`))).length,
    settle,
    close: () => {
      server.close();
      udp.close();
    },
  };
}

async function assertNoNetwork(routes: { route: string; rule: string; refused: string }[], { reached, settle }: { reached(): number; settle(): Promise<void> }): Promise<void> {
  await inTemp(async (dir) => {
    const s = makeSample(join(dir, 'repo'));
    writeFileSync(join(s, 'src/core/discount.ts'), 'export const d = 1;\n');
    for (const { route, rule, refused } of routes) {
      setRule(s, 'no-console', rule);
      const run = await check(s);
      assert.equal(run.code, 2, `${route}: ${run.stdout}`);
      assert.deepEqual(
        run.stdout.split('\n').filter((line) => line.includes('error[rule-crashed]')),
        [`.lawcheck/rules/no-console.mjs  error[rule-crashed]  ${refused}: ${REFUSED_NET}`],
        route,
      );
    }
  });
  await settle();
  assert.equal(reached(), 0, 'a rule reached the listener');
}

test('test 770: a rule that connects through net.connect, fetch, dns.lookup, process.getBuiltinModule(\'node:http\') or a dynamic import of node:https is rule-crashed, and reaches no listener', async () => {
  const at = await listening();
  try {
    const call = 'throws on src/core/discount.ts';
    await assertNoNetwork(
      [
        { route: 'net.connect', rule: `import { connect } from 'node:net';\nexport function check() { connect(${at.tcp}, '127.0.0.1'); return [{ message: 'connected' }]; }\n`, refused: call },
        { route: 'fetch', rule: `export async function check() { await fetch('http://127.0.0.1:${at.tcp}/'); return [{ message: 'fetched' }]; }\n`, refused: call },
        { route: 'dns.lookup', rule: `import { lookup } from 'node:dns';\nexport async function check() { const address = await new Promise((done, fail) => lookup('localhost', (error, found) => (error ? fail(error) : done(found)))); return [{ message: 'resolved ' + address }]; }\n`, refused: call },
        { route: 'process.getBuiltinModule', rule: `export async function check() { await new Promise((done, fail) => process.getBuiltinModule('node:http').get('http://127.0.0.1:${at.tcp}/', done).on('error', fail)); return [{ message: 'got' }]; }\n`, refused: call },
        { route: 'a dynamic import', rule: `export async function check() { const https = await import('node:https'); await new Promise((done, fail) => https.get('https://127.0.0.1:${at.tcp}/', done).on('error', fail)); return [{ message: 'got' }]; }\n`, refused: call },
      ],
      at,
    );
  } finally {
    at.close();
  }
});

test('test 771: a rule that listens on a port, sends over UDP, opens a WebSocket or binds the class of a pipe is rule-crashed, and reaches no listener', async () => {
  const at = await listening();
  try {
    const call = 'throws on src/core/discount.ts';
    await assertNoNetwork(
      [
        { route: 'a server in the load', rule: `import { createServer } from 'node:net';\ncreateServer().listen(0, '127.0.0.1');\nexport function check() { return [{ message: 'listened' }]; }\n`, refused: 'fails to load' },
        { route: 'dgram', rule: `import { createSocket } from 'node:dgram';\nexport async function check() { const socket = createSocket('udp4'); await new Promise((done, fail) => socket.send('x', ${at.udp}, '127.0.0.1', (error) => (error ? fail(error) : done()))); return [{ message: 'sent' }]; }\n`, refused: call },
        { route: 'WebSocket', rule: `export async function check() { const socket = new WebSocket('ws://127.0.0.1:${at.tcp}/'); await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; }); return [{ message: 'opened' }]; }\n`, refused: call },
        { route: 'the class of a pipe', rule: `export function check() { const Pipe = process.stdout._handle.constructor; const pipe = new Pipe(1); return [{ message: 'bound ' + pipe.bind(process.platform === 'win32' ? '\\\\\\\\.\\\\pipe\\\\lawcheck-771' : '\\0lawcheck-771') + ' listened ' + pipe.listen(1) }]; }\n`, refused: call },
      ],
      at,
    );
  } finally {
    at.close();
  }
});

test('test 772: a rule that binds, listens or connects through the class of a raw TCP handle, or binds a net.BoundSocket where Node has one, is rule-crashed, and reaches no listener', async () => {
  const at = await listening();
  try {
    const call = 'throws on src/core/discount.ts';
    const tcp = "import { Socket } from 'node:net';\nimport { TLSSocket } from 'node:tls';\nconst TCP = new TLSSocket(null)._handle._parent.constructor;\n";
    const routes = [
      { route: 'a raw TCP handle that listens', rule: `${tcp}export function check() { const server = new TCP(1); return [{ message: 'bound ' + server.bind('127.0.0.1', 0) + ' listened ' + server.listen(1) }]; }\n`, refused: call },
      { route: 'a raw TCP handle that connects and writes', rule: `${tcp}export async function check() { const handle = new TCP(0); const request = new TCP(0); await new Promise((done) => { request.oncomplete = () => new Socket({ handle }).write('sent', done); handle.connect(request, '127.0.0.1', ${at.tcp}); }); return [{ message: 'wrote' }]; }\n`, refused: call },
      { route: 'the TLS handle, which passes bind to its TCP handle', rule: `${tcp}export function check() { return [{ message: 'bound ' + new TLSSocket(null)._handle.bind('127.0.0.1', 0) }]; }\n`, refused: call },
    ];
    if ('BoundSocket' in process.getBuiltinModule('node:net')) {
      routes.push({ route: 'net.BoundSocket', rule: `import { BoundSocket } from 'node:net';\nexport function check() { new BoundSocket({ host: '127.0.0.1', port: 0 }); return [{ message: 'bound' }]; }\n`, refused: call });
    }
    await assertNoNetwork(routes, at);
  } finally {
    at.close();
  }
});

type Listed = { closed: string[]; open: string[]; every?: 'function' };

// What src/runner/network.ts closes on Node 24, whose permission model has no permission for the network, and what it leaves open because the route to the network runs through a function it closes. A module of Node 24 that gains an export fails test 1002 until someone decides which list it belongs to; a closed export must come out of the runner as the refusal. From Node 25 the permission model refuses the network itself, so an export a later major adds opens nothing, and the newest Node that CI runs already has exports these lists leave out.
const NETWORK_MODULES: Record<string, Listed> = {
  'node:net': {
    closed: ['BoundSocket', '_TransferredBoundSocket', '_createServerHandle', 'connect', 'createConnection'],
    open: ['BlockList', 'Server', 'Socket', 'SocketAddress', 'Stream', '_normalizeArgs', 'createServer', 'getDefaultAutoSelectFamily', 'getDefaultAutoSelectFamilyAttemptTimeout', 'isIP', 'isIPv4', 'isIPv6', 'setDefaultAutoSelectFamily', 'setDefaultAutoSelectFamilyAttemptTimeout'],
  },
  'node:dgram': { closed: [], open: [], every: 'function' },
  'node:dns': { closed: [], open: [], every: 'function' },
  'node:dns/promises': { closed: [], open: [], every: 'function' },
  'node:http': {
    closed: ['WebSocket'],
    open: ['Agent', 'ClientRequest', 'CloseEvent', 'IncomingMessage', 'METHODS', 'MessageEvent', 'OutgoingMessage', 'STATUS_CODES', 'Server', 'ServerResponse', '_connectionListener', 'createServer', 'get', 'globalAgent', 'isValidHeaderName', 'isValidHeaderValue', 'maxHeaderSize', 'request', 'setGlobalProxyFromEnv', 'setMaxIdleHTTPParsers', 'validateHeaderName', 'validateHeaderValue'],
  },
  'node:https': { closed: [], open: ['Agent', 'Server', 'createServer', 'get', 'globalAgent', 'request'] },
  'node:http2': {
    closed: [],
    open: ['Http2ServerRequest', 'Http2ServerResponse', 'connect', 'constants', 'createSecureServer', 'createServer', 'getDefaultSettings', 'getPackedSettings', 'getUnpackedSettings', 'performServerHandshake', 'sensitiveHeaders'],
  },
  'node:tls': {
    closed: [],
    open: ['CLIENT_RENEG_LIMIT', 'CLIENT_RENEG_WINDOW', 'DEFAULT_CIPHERS', 'DEFAULT_ECDH_CURVE', 'DEFAULT_MAX_VERSION', 'DEFAULT_MIN_VERSION', 'SecureContext', 'Server', 'TLSSocket', 'checkServerIdentity', 'connect', 'convertALPNProtocols', 'createSecureContext', 'createServer', 'getCACertificates', 'getCertificateCompressionAlgorithms', 'getCiphers', 'rootCertificates', 'setDefaultCACertificates'],
  },
};

function moduleProblem(where: string, name: string, state: string, listed: Listed): string | null {
  if (listed.every === 'function') return state === 'function' ? `${where} is a function that the runner leaves open` : null;
  if (listed.closed.includes(name)) return state !== 'closed' ? `${where} is listed as closed and the runner leaves it ${state}` : null;
  if (listed.open.includes(name) || !process.versions.node.startsWith('24.')) return null;
  return `${where} is new in Node ${process.versions.node}: close it in closeNetwork of src/runner/network.ts and list it as closed, or list it as open once its route to the network is a closed function`;
}

test('test 1002: every export of the modules of Node that reach the network is either closed by the runner or listed as one whose route to the network runs through a closed function, so a new export of a Node minor fails here', async () => {
  const states = `export function check() {
  return ${JSON.stringify(Object.keys(NETWORK_MODULES))}.map((id) => {
    const loaded = process.getBuiltinModule(id);
    const found = Object.keys(loaded).sort().map((name) => name + '=' + (typeof loaded[name] !== 'function' ? 'value' : loaded[name].name === 'closed' ? 'closed' : 'function'));
    return { message: id + ' ' + found.join(' ') };
  });
}
`;
  await inTemp(async (dir) => {
    const s = makeSample(join(dir, 'repo'));
    writeFileSync(join(s, 'src/core/discount.ts'), 'export const d = 1;\n');
    setRule(s, 'no-console', states);
    const run = await check(s);
    const seen = new Map<string, Map<string, string>>();
    for (const line of findingLines(run.stdout)) {
      const [id, ...entries] = line.split('  ').slice(2).join('  ').split(' ');
      seen.set(id!, new Map(entries.map((entry) => entry.split('=') as [string, string])));
    }
    assert.deepEqual([...seen.keys()].sort(), Object.keys(NETWORK_MODULES).sort(), run.stdout);
    const problems: string[] = [];
    for (const [id, listed] of Object.entries(NETWORK_MODULES)) {
      for (const [name, state] of seen.get(id)!) {
        const problem = moduleProblem(`${id}.${name}`, name, state, listed);
        if (problem) problems.push(problem);
      }
    }
    assert.deepEqual(problems, []);
  });
});
