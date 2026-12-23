import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { progressBuffer } from '../../dist/adapters/machine/step-record.js';
import { lastStep } from '../../dist/protocol/progress-layout.js';
import { readerOf, siblingsOf } from '../../dist/adapters/readers/choose-reader.js';
import { RUNES } from '../../dist/adapters/readers/runes.js';
import { record } from '../../dist/thread.js';
import { GROUP_FILES, JUDGED, counted, enc, ownerOfGroup, readGroups, readUses, uncached, withRoot } from './readers-shared.ts';
import type { Counted } from './readers-shared.ts';

const PACKS = ['csharp', 'jvm', 'ruby', 'rust', 'swift'];

const packOf = (root: string, group: string) => readFileSync(join(root, '.lawcheck', '.local', 'readers', group), 'utf8');

const entries = (root: string, group: string) => Object.keys(JSON.parse(packOf(root, group).slice(packOf(root, group).indexOf('\n') + 1)));

function forge(text: string, change: (body: Record<string, unknown>) => void): string {
  const body = JSON.parse(text.slice(text.indexOf('\n') + 1));
  change(body);
  const json = JSON.stringify(body);
  return `lawcheck-readers/1 ${createHash('sha256').update(json).digest('hex')}\n${json}`;
}

test('test 790: a second read parses only the files whose uses it reads, takes what the others declare from .lawcheck/.local/readers, and gives the uses a read without the cache gives', async () => {
  const reference = await uncached(GROUP_FILES);
  assert.equal(reference.uses.length, 6);
  assert.ok(reference.uses.every(([, uses]) => uses.length === 1 && uses[0]!.answer.kind === 'file'), JSON.stringify(reference));
  await withRoot(async (root) => {
    const cold = counted();
    assert.deepEqual(await readGroups(root, GROUP_FILES, { runes: cold.runes }), reference);
    assert.deepEqual(cold.parsed, Object.keys(GROUP_FILES).filter((path) => !path.endsWith('.toml')).sort());
    assert.deepEqual(readdirSync(join(root, '.lawcheck', '.local', 'readers')).sort(), PACKS);
    assert.equal(readFileSync(join(root, '.lawcheck', '.local', '.gitignore'), 'utf8'), '*\n');
    const packs = PACKS.map((group) => packOf(root, group));
    const warm = counted();
    assert.deepEqual(await readGroups(root, GROUP_FILES, { runes: warm.runes }), reference);
    assert.deepEqual(warm.parsed, JUDGED);
    assert.deepEqual(PACKS.map((group) => packOf(root, group)), packs);
  });
});

test('test 882: a read that is told not to write the cache reads the packs there are, writes none and no folder, and gives the uses of a read that writes', async () => {
  const reference = await uncached(GROUP_FILES);
  await withRoot(async (root) => {
    const cold = counted();
    assert.deepEqual(await readGroups(root, GROUP_FILES, { runes: cold.runes, listed: [], extra: { cacheWrites: false } }), reference);
    assert.equal(existsSync(join(root, '.lawcheck', '.local')), false);
    await readGroups(root, GROUP_FILES);
    const packs = PACKS.map((group) => packOf(root, group));
    const warm = counted();
    assert.deepEqual(await readGroups(root, GROUP_FILES, { runes: warm.runes, listed: [], extra: { cacheWrites: false } }), reference);
    assert.deepEqual(warm.parsed, JUDGED);
    assert.deepEqual(PACKS.map((group) => packOf(root, group)), packs);
  });
});

test('test 791: after a changed, a renamed and a deleted file, a read with the packs of the read before gives what a read without the cache gives', async () => {
  await withRoot(async (root) => {
    const first = await readGroups(root, GROUP_FILES);
    const changed = { ...GROUP_FILES, 'j/app/Service.java': 'package shop;\npublic class Servant {}\n' };
    const afterChange = counted();
    const outcome = await readGroups(root, changed, { runes: afterChange.runes });
    assert.deepEqual(outcome, await uncached(changed));
    assert.notDeepEqual(outcome, first);
    assert.deepEqual(afterChange.parsed, [...JUDGED, 'j/app/Service.java'].sort());

    const { 'cs/app/Service.cs': moved, ...rest } = changed;
    const renamed = { ...rest, 'cs/app/Services.cs': moved! };
    const afterRename = counted();
    const renamedOutcome = await readGroups(root, renamed, { runes: afterRename.runes });
    assert.deepEqual(renamedOutcome, await uncached(renamed));
    assert.notDeepEqual(renamedOutcome, outcome);
    assert.deepEqual(afterRename.parsed, [...JUDGED, 'cs/app/Services.cs'].sort());
    assert.equal(entries(root, 'csharp').length, 3);

    const before = entries(root, 'ruby').length;
    const { 'rb/app/service.rb': _gone, ...deleted } = renamed;
    const afterDelete = counted();
    const deletedOutcome = await readGroups(root, deleted, { runes: afterDelete.runes });
    assert.deepEqual(deletedOutcome, await uncached(deleted));
    assert.notDeepEqual(deletedOutcome, renamedOutcome);
    assert.deepEqual(afterDelete.parsed, JUDGED);
    assert.equal(entries(root, 'ruby').length, before - 1);
  });
});

test('test 792: another version of Lawcheck, Runes or an extractor, or another grammar, parses every file again and gives what a read without the cache gives', async () => {
  const reference = await uncached(GROUP_FILES);
  const all = Object.keys(GROUP_FILES).filter((path) => !path.endsWith('.toml')).sort();
  await withRoot(async (root) => {
    for (const options of [{ identity: JSON.stringify(['0.1.0-alpha.99', '1.2.0']) }, { identity: JSON.stringify([JSON.parse(RUNES.identity())[0], '1.99.0']) }, { rev: 1 }, { digest: 'another grammar' }]) {
      await readGroups(root, GROUP_FILES);
      const changed = counted(options);
      assert.deepEqual(await readGroups(root, GROUP_FILES, { runes: changed.runes }), reference, JSON.stringify(options));
      assert.deepEqual(changed.parsed, all, JSON.stringify(options));
      const again = counted(options);
      await readGroups(root, GROUP_FILES, { runes: again.runes });
      assert.deepEqual(again.parsed, JUDGED, JSON.stringify(options));
    }
  });
});

test('test 793: a pack that is damaged, cut short, of another shape, larger than 64 MiB or no file is not read, and a read without that fault writes it again', async () => {
  const reference = await uncached(GROUP_FILES);
  const damages: [string, (path: string) => void][] = [
    ['a changed byte', (path) => writeFileSync(path, readFileSync(path, 'utf8').replace('shop.Service', 'shop.Servant'))],
    ['cut short', (path) => writeFileSync(path, readFileSync(path, 'utf8').slice(0, 100))],
    ['another shape', (path) => writeFileSync(path, forge(readFileSync(path, 'utf8'), (body) => (body[Object.keys(body)[0]!] = [['shop.Service'], 5])))],
    ['empty', (path) => writeFileSync(path, '')],
    ['a folder', (path) => (rmSync(path), mkdirSync(path))],
    [
      'whole but larger than 64 MiB',
      (path) =>
        writeFileSync(
          path,
          forge(readFileSync(path, 'utf8'), (body) => {
            for (let i = 0; i < 300_000; i++) body[createHash('sha256').update(String(i)).digest('hex')] = [['x'.repeat(160)], null];
          }),
        ),
    ],
  ];
  for (const [what, damage] of damages) {
    await withRoot(async (root) => {
      await readGroups(root, GROUP_FILES);
      const pack = join(root, '.lawcheck', '.local', 'readers', 'jvm');
      damage(pack);
      if (what.startsWith('whole')) assert.ok(statSync(pack).size > 64 * 1024 * 1024);
      const after = counted();
      assert.deepEqual(await readGroups(root, GROUP_FILES, { runes: after.runes }), reference, what);
      assert.deepEqual(after.parsed, [...JUDGED, 'j/app/Service.java', 'k/app/Clock.kt'].sort(), what);
      const again = counted();
      await readGroups(root, GROUP_FILES, { runes: again.runes });
      assert.deepEqual(again.parsed, what === 'a folder' ? [...JUDGED, 'j/app/Service.java', 'k/app/Clock.kt'].sort() : JUDGED, what);
    });
  }
});

test('test 794: a pack that git lists, whatever the case of its folders\' names, or that lies behind a link or in another repository, is neither read nor written, while the same pack in its own folder would change the uses', async () => {
  const reference = await uncached(GROUP_FILES);
  const empty = (text: string) => forge(text, (body) => Object.keys(body).forEach((key) => (body[key] = [[], null])));
  await withRoot(async (root) => {
    await readGroups(root, GROUP_FILES);
    const pack = join(root, '.lawcheck', '.local', 'readers', 'jvm');
    const forged = empty(readFileSync(pack, 'utf8'));
    writeFileSync(pack, forged);
    assert.deepEqual(await readGroups(root, GROUP_FILES, { runes: counted().runes, listed: ['.lawcheck/.local/readers/jvm'] }), reference);
    assert.equal(readFileSync(pack, 'utf8'), forged);
    for (const listed of ['.lawcheck/.LOCAL/readers/jvm', '.Lawcheck/.Local/readers/jvm']) {
      assert.deepEqual(await readGroups(root, GROUP_FILES, { runes: counted().runes, listed: [listed] }), reference, listed);
      assert.equal(readFileSync(pack, 'utf8'), forged, listed);
    }
    mkdirSync(join(root, '.lawcheck', '.local', 'readers', '.git'));
    assert.deepEqual(await readGroups(root, GROUP_FILES), reference);
    assert.equal(readFileSync(pack, 'utf8'), forged);
    rmSync(join(root, '.lawcheck', '.local', 'readers', '.git'), { recursive: true });
    const planted = await readGroups(root, GROUP_FILES);
    assert.notDeepEqual(planted, reference);
  });
  await withRoot(async (root) => {
    await withRoot(async (elsewhere) => {
      await readGroups(elsewhere, GROUP_FILES);
      const pack = join(elsewhere, '.lawcheck', '.local', 'readers', 'jvm');
      const forged = empty(readFileSync(pack, 'utf8'));
      writeFileSync(pack, forged);
      symlinkSync(join(elsewhere, '.lawcheck', '.local'), join(root, '.lawcheck', '.local'), process.platform === 'win32' ? 'junction' : 'dir');
      assert.deepEqual(await readGroups(root, GROUP_FILES), reference);
      assert.equal(readFileSync(pack, 'utf8'), forged);
      assert.deepEqual(readdirSync(join(elsewhere, '.lawcheck', '.local', 'readers')).sort(), PACKS);
    });
  });
});

test('test 795: a folder the cache cannot be written to, or that is a file, changes nothing of the uses', async () => {
  const reference = await uncached(GROUP_FILES);
  await withRoot(async (root) => {
    writeFileSync(join(root, '.lawcheck', '.local'), 'not a folder');
    assert.deepEqual(await readGroups(root, GROUP_FILES), reference);
    assert.equal(readFileSync(join(root, '.lawcheck', '.local'), 'utf8'), 'not a folder');
  });
  await withRoot(async (root) => {
    mkdirSync(join(root, '.lawcheck', '.local', 'readers'), { recursive: true });
    chmodSync(join(root, '.lawcheck', '.local', 'readers'), 0o500);
    try {
      assert.deepEqual(await readGroups(root, GROUP_FILES), reference);
      assert.deepEqual(await readGroups(root, GROUP_FILES), reference);
    } finally {
      chmodSync(join(root, '.lawcheck', '.local', 'readers'), 0o700);
    }
  });
});

test('test 796: two reads at once each give what a read without the cache gives, and leave packs a third read takes', async () => {
  const reference = await uncached(GROUP_FILES);
  await withRoot(async (root) => {
    const [one, two] = await Promise.all([readGroups(root, GROUP_FILES), readGroups(root, GROUP_FILES)]);
    assert.deepEqual(one, reference);
    assert.deepEqual(two, reference);
    const third = counted();
    assert.deepEqual(await readGroups(root, GROUP_FILES, { runes: third.runes }), reference);
    assert.deepEqual(third.parsed, JUDGED);
    assert.deepEqual(readdirSync(join(root, '.lawcheck', '.local', 'readers')).sort(), PACKS);
  });
});

test('test 797: a read that a reader failure stops keeps what it read before the failure, and the next read gives what a read without the cache gives', async () => {
  const reference = await uncached(GROUP_FILES);
  await withRoot(async (root) => {
    const failing = counted({ fail: 'k/app/Clock.kt' });
    const paths = Object.keys(GROUP_FILES).sort();
    const outcome = await readUses(
      { root, files: paths, bytes: (path: string) => enc.encode(GROUP_FILES[path]!), ownerOf: ownerOfGroup(GROUP_FILES), read: JUDGED.map((path) => ({ path, view: (readerOf(path, GROUP_FILES[path]!, siblingsOf(paths)) as any).view })) },
      failing.runes,
    );
    assert.ok('error' in outcome);
    assert.equal(outcome.error.file, 'k/app/Clock.kt');
    assert.deepEqual(readdirSync(join(root, '.lawcheck', '.local', 'readers')).sort(), ['csharp', 'jvm']);
    const next = counted();
    assert.deepEqual(await readGroups(root, GROUP_FILES, { runes: next.runes }), reference);
    assert.deepEqual(next.parsed, [...JUDGED, 'k/app/Clock.kt', 'rb/app/service.rb', 'rs/src/app.rs', 'rs/src/lib.rs', 'sw/Package.swift', 'sw/src/app/Service.swift'].sort());
  });
});

test('test 798: after its last parse a read marks the step resolving the uses, which names no file, whether the files before came from a parse or from the cache', async () => {
  const progress = progressBuffer();
  record.attach(progress);
  await withRoot(async (root) => {
    for (const run of ['without the cache', 'with the cache']) {
      await readGroups(root, GROUP_FILES);
      assert.deepEqual({ what: lastStep(progress).what, file: lastStep(progress).file }, { what: 'resolving the uses', file: null }, run);
    }
  });
});

test('test 790: a C# file read only for what it declares stays in the reach of the projects, from a parse and from the cache', async () => {
  const project = (references: string) => `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup>${references}</ItemGroup></Project>\n`;
  const files: Record<string, string> = {
    'a/A.csproj': project('<ProjectReference Include="../c/C.csproj" />'),
    'a/Use.cs': 'using Shared;\nnamespace A { public class Use { public Thing T; } }\n',
    'b/B.csproj': project(''),
    'b/Thing.cs': 'namespace Shared { public class Thing {} }\n',
    'c/C.csproj': project(''),
    'c/Thing.cs': 'namespace Shared { public class Thing {} }\n',
  };
  const paths = Object.keys(files).sort();
  const read = async (root: string) => {
    const outcome = await readUses(
      { root, files: paths, bytes: (path: string) => enc.encode(files[path]!), ownerOf: (path: string) => (files[path] === undefined ? undefined : '#untyped'), read: [{ path: 'a/Use.cs', view: (readerOf('a/Use.cs', files['a/Use.cs']!, siblingsOf(paths)) as any).view }] },
      counted().runes,
    );
    assert.ok('uses' in outcome, JSON.stringify(outcome));
    return [...outcome.uses];
  };
  await withRoot(async (root) => {
    for (const run of ['without the cache', 'with the cache']) {
      const uses = await read(root);
      assert.deepEqual(uses, [['a/Use.cs', [{ line: 2, answer: { kind: 'file', file: 'c/Thing.cs' } }]]], run);
    }
  });
});

test('test 2461: the uses of shell scripts are never taken from the cache, so what an older rev of the reader found cannot answer', async () => {
  const files: Record<string, string> = { 'app/run.sh': '. ../lib/common.sh\n', 'lib/common.sh': 'x=1\n' };
  const paths = Object.keys(files).sort();
  const read = async (root: string, { runes }: Counted) => {
    const outcome = await readUses(
      { root, files: paths, bytes: (path: string) => enc.encode(files[path]!), ownerOf: () => 'owner', read: [{ path: 'app/run.sh', view: (readerOf('app/run.sh', files['app/run.sh']!, siblingsOf(paths)) as any).view }] },
      runes,
    );
    assert.ok('uses' in outcome, JSON.stringify(outcome));
    return [...outcome.uses];
  };
  await withRoot(async (root) => {
    const older = counted({ rev: -1 });
    const first = await read(root, older);
    assert.deepEqual(first, [['app/run.sh', [{ line: 1, answer: { kind: 'file', file: 'lib/common.sh' } }]]]);
    const now = counted();
    assert.deepEqual(await read(root, now), first);
    assert.deepEqual(now.parsed, ['app/run.sh']);
    assert.equal(existsSync(join(root, '.lawcheck', '.local', 'readers')), false);
  });
});
