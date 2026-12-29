// The names Node 24 loads from itself when written with no node: prefix, as `builtinModules` of node:module lists them. The ones it takes only with the prefix, such as node:test, are packages without it.
const BUILTINS = new Set(
  [
    '_http_agent _http_client _http_common _http_incoming _http_outgoing _http_server _stream_duplex _stream_passthrough _stream_readable',
    '_stream_transform _stream_wrap _stream_writable _tls_common _tls_wrap assert assert/strict async_hooks buffer child_process cluster',
    'console constants crypto dgram diagnostics_channel dns dns/promises domain events fs fs/promises http http2 https inspector',
    'inspector/promises module net os path path/posix path/win32 perf_hooks process punycode querystring readline readline/promises repl',
    'stream stream/consumers stream/promises stream/web string_decoder sys timers timers/promises tls trace_events tty url util util/types v8',
    'vm wasi worker_threads zlib',
  ].join(' ').split(' '),
);

export function isNodeBuiltin(specifier: string): boolean {
  return BUILTINS.has(specifier);
}
