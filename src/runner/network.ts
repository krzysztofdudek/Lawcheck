import { syncBuiltinESMExports } from 'node:module';

function closed(): never {
  throw Object.assign(new Error('the network is closed to script rules'), { code: 'ERR_ACCESS_DENIED', permission: 'Net' });
}

function shut(target: object, names: string[]): void {
  for (const name of names) if (name in target) Object.defineProperty(target, name, { value: closed });
}

// Node 24's permission model has no permission for the network; Node 25 and later refuse it themselves. Before the rule loads, the runner replaces with one refusal the functions of node:net, node:dgram and node:dns that reach the network, the globals and the export of node:http that open a connection, and the methods by which the classes of a TCP handle and of a pipe handle bind, listen and connect. A rule reaches those classes through the handle of a socket, as a TLS socket with no socket of its own makes one, and a pipe handle opens no network on its own, so its open stays for the runner's standard streams.
export function closeNetwork(): void {
  const net = process.getBuiltinModule('node:net');
  const tls = new (process.getBuiltinModule('node:tls').TLSSocket)(null as never) as unknown as { _handle: { _parent: object }; destroy(): void };
  shut(Object.getPrototypeOf(tls._handle._parent), ['open', 'bind', 'bind6', 'listen', 'connect', 'connect6']);
  tls.destroy();
  shut(Object.getPrototypeOf((process.stdout as unknown as { _handle: object })._handle), ['bind', 'listen', 'connect']);
  shut(net, ['connect', 'createConnection', '_createServerHandle', 'BoundSocket', '_TransferredBoundSocket']);
  shut(net.Socket.prototype, ['connect']);
  shut(net.Server.prototype, ['listen', '_listen2']);
  for (const id of ['node:dgram', 'node:dns', 'node:dns/promises']) {
    const module = process.getBuiltinModule(id) as Record<string, unknown>;
    shut(module, Object.keys(module).filter((name) => typeof module[name] === 'function'));
  }
  shut(process.getBuiltinModule('node:http'), ['WebSocket']);
  shut(globalThis, ['fetch', 'WebSocket', 'EventSource']);
  syncBuiltinESMExports();
}
