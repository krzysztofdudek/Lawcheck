import { walk } from '../../core/law/law.js';
import type { Law } from '../../core/law/law.js';
import { listInForce } from '../../core/law/may-use.js';
import type { TypedFile } from '../../core/law/typing.js';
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

interface UnreadableConfig {
  file: string;
  message: string;
}

function configsRow(configs: UnreadableConfig[], first: string): Row {
  const isOne = configs.length === 1;
  const message = `${plural(configs.length, 'configuration file')} could not be read, so the uses that go through ${isOne ? 'it' : 'them'} are not followed`;
  const next = isOne ? `fix ${present(configs[0]).file} so that it parses` : 'fix the files named above so that they parse';
  return note(`${first}; ${message}`, stepTo(thenAgain(next, 'doctor')), configs.map((config) => config.message));
}

export async function readersRow(inputs: Inputs, found: Found): Promise<Row> {
  try {
    return await usesRow(inputs, found);
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    return failOf(error.errors, inputs.tools.hide);
  }
}

async function triedUses({ tools, grammarDir }: Inputs, found: Found): Promise<{ tried: Tried; configs: UnreadableConfig[] }> {
  const { readers, record } = tools;
  const { files, typed } = found;
  const read = present(found.read);
  const grammars = grammarDir === undefined ? {} : { grammarDir };
  const reader = readers.open({ root: present(found.root), files, read, typed, cacheWrites: false, ...grammars });
  const tried: Tried = [];
  const configs = new Map<string, UnreadableConfig>();
  const source = { read, letGo: () => reader.letGo() };
  await inPortions({ record, source }, typed.filter(({ type }) => listInForce(type) !== null), async (portion) => {
    const toRead = usesToRead(readers, files, portion);
    for (const { path, view } of toRead) tried.push(view?.language ?? extensionOf(path).slice(1));
    if (toRead.length === 0) return;
    const outcome = await reader.uses(toRead);
    if ('error' in outcome) throw new Stop([outcome.error]);
    for (const config of outcome.unreadable) if (!configs.has(config.message)) configs.set(config.message, config);
  });
  return { tried, configs: [...configs.values()] };
}

async function usesRow(inputs: Inputs, found: Found): Promise<Row> {
  const { tools: { readers }, grammarDir } = inputs;
  const { failure, count } = await tryGrammars(readers, grammarDir);
  if (failure !== null) return fail(failure.message, stepTo(present(failure.next)));
  const grammars = `the ${count} grammars load`;
  if (!hasMayUse(present(found.law))) return ok(`no type has may_use, so no use is read; ${grammars}`);
  const unread = unreadOf(readers, found.files, found.typed);
  const { tried, configs } = await triedUses(inputs, found);
  const read = `${readPart(tried)}; ${grammars}`;
  if (configs.length > 0) return configsRow(configs, unread.length > 0 ? unreadPart(unread) : read);
  return unread.length > 0 ? note(unreadPart(unread), stepTo('lawcheck docs languages')) : ok(read);
}
