import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readerOf, siblingsOf } from '../../dist/adapters/readers/choose-reader.js';
import { ruleReads as readsWith } from '../../dist/adapters/readers/rule-reads.js';
import { UsesOfRun } from '../../dist/adapters/readers/read-uses.js';
import type { HowToRead, UsesOfRunInput } from '../../dist/adapters/readers/read-uses.js';
import type { RuleReadsInput } from '../../dist/adapters/readers/rule-asks.js';
import { Founds } from '../../dist/adapters/readers/founds.js';
import { RunNames } from '../../dist/adapters/readers/run-names.js';
import { RUNES } from '../../dist/adapters/readers/runes.js';
import type { Runes } from '../../dist/adapters/readers/runes.js';
import { Unreadable } from '../../dist/adapters/readers/unreadable.js';
import { isBinary } from '../../dist/core/text/lines.js';
import { record } from '../../dist/thread.js';

type Plain<Input> = Omit<Input, 'record' | 'bytes'> & { bytes: (path: string) => Uint8Array };

const asRead = (bytes: (path: string) => Uint8Array) => Object.assign((path: string) => bytes(path), { startsBinary: (path: string) => isBinary(bytes(path)) });

type ReadInput = Omit<UsesOfRunInput, 'siblings' | 'threads' | 'names' | 'founds'> & HowToRead & { read: Parameters<UsesOfRun['read']>[0] };

// The uses of a run read in the thread that asks for them.
export function usesOfRun(input: Plain<Omit<ReadInput, 'read'>>, runes: Runes = RUNES): UsesOfRun {
  const names = new RunNames();
  const founds = new Founds((group) => names.groups.has(group));
  return new UsesOfRun({ record, siblings: siblingsOf(input.files), threads: null, names, founds, ...input, bytes: asRead(input.bytes) }, runes);
}

export const readUses = (input: Plain<ReadInput>, runes?: Runes) => usesOfRun(input, runes).read(input.read, input);

export const ruleReads = (input: Plain<RuleReadsInput>, runes?: Runes) => readsWith({ record, ...input, bytes: asRead(input.bytes) }, runes);

export type Hint = { kind: 'path'; specifier: string } | { kind: 'symbol'; symbolKey: string };

export type Kind =
  | { kind: 'resolved'; owner: string; resolvedFile: string }
  | { kind: 'ambiguous'; candidates?: string[] }
  | { kind: 'absent'; reason?: string; resolvedFile?: string };

export interface FakeOptions {
  uses?: Record<string, { line: number; candidates: Hint[] }[]>;
  classifyUse?: (candidates: Hint[], from: string) => Kind;
  failGrammar?: string;
  failUses?: string;
  failDeclarations?: string;
  failProject?: boolean;
  failAssemble?: string;
  failClassify?: string;
  failParse?: string;
}

export function fake(options: FakeOptions) {
  const record = { loaded: [] as string[], parsed: [] as string[], declared: [] as string[], classified: [] as string[], project: 0 };
  const runes = {
    ...RUNES,
    createHost: () => ({
      getParser: async (extension: string) => {
        if (extension === options.failGrammar) throw new Error(`cannot load ${extension}\nsecond line`);
        record.loaded.push(extension);
        return {};
      },
      withParsedFile: async (path: string, _content: string, fn: (tree: unknown) => unknown) => {
        if (path === options.failParse) throw new Error('parse broke');
        record.parsed.push(path);
        return fn({});
      },
      newParser: () => ({}),
    }),
    extractorForLanguage: (language: string) => ({
      languages: new Set([language]),
      rev: 1,
      declarations: (file: { path: string }) => {
        if (file.path === options.failDeclarations) throw new Error('declarations broke');
        record.declared.push(file.path);
        return [];
      },
      uses: (file: { path: string }) => {
        if (file.path === options.failUses) throw new Error('uses broke\nmore');
        return options.uses?.[file.path] ?? [];
      },
    }),
    extractCsharpRefs: (file: { path: string }) => ({ fileNs: '', scope: { globalPrefixes: [], globalAliases: new Map(), globalStatics: [] }, refs: [], fileLocalTypes: [], path: file.path }),
    assembleCsharpCandidates: (extract: { path: string }) => {
      if (extract.path === options.failAssemble) throw new Error('assembly broke');
      return options.uses?.[extract.path] ?? [];
    },
    buildCsharpProjectScopes: () => {
      record.project++;
      if (options.failProject) throw new Error('scopes broke');
      return new Map();
    },
    buildCsharpReachability: () => ({}),
    makeResolver: () => ({
      classifyUse: (candidates: Hint[], from: string) => {
        if (from === options.failClassify) throw new Error('classify broke');
        record.classified.push(`${from} ${candidates.map((hint) => (hint.kind === 'path' ? hint.specifier : hint.symbolKey)).join(' ')}`);
        return options.classifyUse ? options.classifyUse(candidates, from) : { kind: 'absent' };
      },
    }),
    makeResolvePathToFile: () => () => undefined,
  };
  return { runes: runes as any, record };
}

export const enc = new TextEncoder();

export function input(files: Record<string, string>, read: string[], extra: Partial<Parameters<typeof readUses>[0]> = {}) {
  const paths = Object.keys(files).sort();
  const siblings = siblingsOf(paths);
  return {
    root: '/nowhere',
    files: paths,
    bytes: (path: string) => {
      if (files[path] === undefined) throw new Unreadable(path, 'ENOENT');
      return enc.encode(files[path]);
    },
    ownerOf: (path: string) => (files[path] === undefined ? undefined : 'owner'),
    read: read.map((path) => {
      const reader = readerOf(path, files[path]!, siblings);
      assert.ok(reader.reader, path);
      return { path, view: reader.view };
    }),
    ...extra,
  };
}

// One file whose uses are read in each name-binding group, and the file it uses: Java by a name of its own package, C# through a global using of another file.
export const GROUP_FILES: Record<string, string> = {
  'cs/Globals.cs': 'global using App;\n',
  'cs/app/Service.cs': 'namespace App { public class Service {} }\n',
  'cs/domain/Order.cs': 'namespace Domain { public class Order { Service service; } }\n',
  'j/app/Service.java': 'package shop;\npublic class Service {}\n',
  'j/domain/Order.java': 'package shop;\npublic class Order { Service service; }\n',
  'k/app/Clock.kt': 'package app\nclass Clock\n',
  'k/domain/Watch.kt': 'package domain\nimport app.Clock\nclass Watch(val clock: Clock)\n',
  'rb/app/service.rb': 'class Service\nend\n',
  'rb/domain/order.rb': 'class Order\n  def go\n    Service.new\n  end\nend\n',
  'rs/Cargo.toml': '[package]\nname = "shop"\nversion = "0.1.0"\n',
  'rs/src/app.rs': 'pub struct Service;\n',
  'rs/src/domain.rs': 'use crate::app::Service;\npub fn go() -> Service { Service }\n',
  'rs/src/lib.rs': 'mod app;\nmod domain;\n',
  'sw/Package.swift': '// swift-tools-version:5.9\nimport PackageDescription\nlet package = Package(name: "Shop", targets: [.target(name: "Shop", path: "src")])\n',
  'sw/src/app/Service.swift': 'struct Service {}\n',
  'sw/src/domain/Order.swift': 'struct Order { let service: Service }\n',
};

export const JUDGED = ['cs/domain/Order.cs', 'j/domain/Order.java', 'k/domain/Watch.kt', 'rb/domain/order.rb', 'rs/src/domain.rs', 'sw/src/domain/Order.swift'];

export interface Counted {
  runes: any;
  parsed: string[];
}

export function counted(options: { identity?: string; digest?: string; rev?: number; fail?: string } = {}): Counted {
  const parsed: string[] = [];
  const runes = {
    ...RUNES,
    ...(options.identity === undefined ? {} : { identity: () => options.identity! }),
    ...(options.rev === undefined
      ? {}
      : {
          extractorForLanguage: (language: string) => {
            const extractor = RUNES.extractorForLanguage(language);
            return extractor === undefined ? undefined : { ...extractor, rev: extractor.rev + options.rev! };
          },
        }),
    createHost: (dir: string) => {
      const host = RUNES.createHost(dir);
      return {
        getParser: (extension: string) => host.getParser(extension),
        withParsedFile: (path: string, content: string, fn: (tree: any) => unknown, language?: string) => {
          parsed.push(path);
          if (path === options.fail) return Promise.reject(new Error('the reader broke'));
          return host.withParsedFile(path, content, fn, language);
        },
        newParser: () => host.newParser(),
        grammarDigestForLanguage: (language: string) => `${host.grammarDigestForLanguage!(language)}${options.digest ?? ''}`,
      };
    },
  };
  return { runes, parsed };
}

export async function withRoot<T>(body: (root: string) => Promise<T>, law = true): Promise<T> {
  const root = mkdtempSync(join(tmpdir(), 'lawcheck-readers-'));
  try {
    if (law) mkdirSync(join(root, '.lawcheck'));
    return await body(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

export const ownerOfGroup = (files: Record<string, string>) => (path: string) => (files[path] === undefined ? undefined : /\/app[/.]/.test(path) ? 'app' : /\/domain[/.]/.test(path) ? 'domain' : '#untyped');

export async function readGroups(root: string, files: Record<string, string>, { runes = counted().runes, listed = [], extra = {} }: { runes?: any; listed?: string[]; extra?: Partial<Parameters<typeof readUses>[0]> } = {}) {
  const paths = [...Object.keys(files), ...listed].sort();
  const siblings = siblingsOf(paths);
  const outcome = await readUses(
    {
      root,
      files: paths,
      bytes: (path: string) => enc.encode(files[path] ?? ''),
      ownerOf: ownerOfGroup(files),
      read: JUDGED.filter((path) => files[path] !== undefined).map((path) => ({ path, view: (readerOf(path, files[path]!, siblings) as any).view })),
      ...extra,
    },
    runes,
  );
  assert.ok('uses' in outcome, JSON.stringify(outcome));
  return { uses: [...outcome.uses] };
}

export async function uncached(files: Record<string, string>) {
  return withRoot((root) => readGroups(root, files), false);
}

export function reads(files: Record<string, string>, runes: any) {
  const paths = Object.keys(files).sort();
  const bound = paths.map((path) => ({ path, text: files[path]! }));
  const serve = ruleReads({ root: '/nowhere', files: paths, bytes: (path) => enc.encode(files[path]!), ownerOf: () => 'owner', typeOf: (path) => (path.startsWith('app/') ? 'app' : null) }, runes)(bound);
  return { serve, file: (path: string) => ({ path, text: files[path]! }) };
}
