import { walk } from '../../core/law/law.js';
import type { Law } from '../../core/law/law.js';
import { listInForce } from '../../core/law/may-use.js';
import type { TypedFile } from '../../core/law/typing.js';
import type { UnreadableConfig } from '../../core/doors/readers.js';
import { Stop } from '../../core/report/errors.js';
import { thenAgain } from '../../core/report/next-steps.js';
import { plural } from '../../core/text/numbers.js';
import { extensionOf } from '../../core/uses/not-read.js';
import { tryGrammars } from '../../steps/running/readers-tried.js';
import { inPortions } from '../../steps/running/portion/texts.js';
import { unreadOf, usesToRead } from '../../steps/running/portion/uses.js';
import { fail, failOf, note, ok, stepTo } from './rows.js';
import type { Found, Inputs, Row } from './rows.js';
import { present } from '../../core/text/present.js';

function hasMayUse({ types }: Law): boolean {
  let found = false;
  walk(types, (type) => {
    if (type.mayUse !== null) found = true;
  });
  return found;
}

function countEach(names: string[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts.keys()].sort().map((name) => [name, present(counts.get(name))]);
}

// The language of a file whose uses are read, or the ending of one that holds no script.
type Tried = string[];

function readPart(tried: Tried): string {
  const named = countEach(tried).map(([language, count]) => `${language} ${count}`).join(', ');
  return `uses are read in ${plural(tried.length, 'file')}${named === '' ? '' : `: ${named}`}`;
}

function unreadPart(unread: TypedFile[]): string {
  const extensions = countEach(unread.map(({ path }) => extensionOf(path)));
  const named = extensions.map(([extension, count]) => `${count} ${extension}`).join(', ');
  return `${plural(unread.length, 'file')} ${unread.length === 1 ? 'is' : 'are'} not read for uses: ${named}, so check warns uses-not-read`;
}

function fixOf(files: string[]): string {
  if (files.length > 1) return 'fix the files named above so that they parse';
  const file = present(files[0]);
  // Swift compiles a manifest that computes a target, so it parses and still tells the reader nothing.
  return file.endsWith('Package.swift') ? `write each name and path in ${file} as plain text` : `fix ${file} so that it parses`;
}

function inPartPart(count: number): string {
  return count === 0 ? '' : `; ${plural(count, 'file')} ${count === 1 ? 'is' : 'are'} read in part, so check warns uses-not-read`;
}

function configsRow(configs: UnreadableConfig[], first: string): Row {
  const files = configs.filter(({ what }) => what === 'config').map(({ file }) => file);
  const projects = configs.length - files.length;
  const said = [first];
  if (files.length > 0) said.push(`${plural(files.length, 'configuration file')} could not be read, so the uses that go through ${files.length === 1 ? 'it' : 'them'} are not followed`);
  if (projects > 0) said.push(`the modules of ${plural(projects, 'Swift project')} are not known, so the names that ${projects === 1 ? 'its' : 'their'} files declare for one another are not followed`);
  const next = files.length === 0 ? stepTo('lawcheck docs languages') : stepTo(thenAgain(fixOf(files), 'doctor'));
  return note(said.join('; '), next, configs.map((config) => config.message));
}

export async function readersRow(inputs: Inputs, found: Found): Promise<Row> {
  try {
    return await usesRow(inputs, found);
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    return failOf(error.errors, inputs.tools.hide);
  }
}

interface TriedUses {
  tried: Tried;
  // How many of the files were read in part.
  inPart: number;
  configs: UnreadableConfig[];
}

async function triedUses({ tools, grammarDir }: Inputs, found: Found): Promise<TriedUses> {
  const { readers, record } = tools;
  const { files, typed } = found;
  const read = present(found.read);
  const grammars = grammarDir === undefined ? {} : { grammarDir };
  const reader = readers.open({ root: present(found.root), files, read, typed, cacheWrites: false, ...grammars });
  const tried: Tried = [];
  let inPart = 0;
  const configs = new Map<string, UnreadableConfig>();
  const source = { read, letGo: () => reader.letGo() };
  await inPortions({ record, source }, typed.filter(({ type }) => listInForce(type) !== null), async (portion) => {
    const toRead = usesToRead(readers, files, portion);
    for (const { path, view } of toRead) tried.push(view?.language ?? extensionOf(path).slice(1));
    if (toRead.length === 0) return;
    const outcome = await reader.uses(toRead);
    if ('error' in outcome) throw new Stop([outcome.error]);
    inPart += outcome.inPart.size;
    for (const config of outcome.unreadable) if (!configs.has(config.message)) configs.set(config.message, config);
  });
  return { tried, inPart, configs: [...configs.values()] };
}

async function usesRow(inputs: Inputs, found: Found): Promise<Row> {
  const { tools: { readers }, grammarDir } = inputs;
  const { failure, count } = await tryGrammars(readers, grammarDir);
  if (failure !== null) return fail(failure.message, stepTo(present(failure.next)));
  const grammars = `the ${count} grammars load`;
  if (!hasMayUse(present(found.law))) return ok(`no type has may_use, so no use is read; ${grammars}`);
  const unread = unreadOf(readers, found.files, found.typed, present(found.law).data);
  const { tried, inPart, configs } = await triedUses(inputs, found);
  const said = `${unread.length > 0 ? unreadPart(unread) : `${readPart(tried)}; ${grammars}`}${inPartPart(inPart)}`;
  if (configs.length > 0) return configsRow(configs, said);
  return unread.length + inPart > 0 ? note(said, stepTo('lawcheck docs languages')) : ok(said);
}
