import { documentOf } from './safe.js';

export type Place = 'commit' | 'push' | 'ci';

export interface Row {
  place: Place;
  on: boolean;
  // The file that runs the check, or one that would and is not run.
  file: string | null;
  idle: boolean;
  // The line of the file from which nobody can tell whether it runs the check.
  unsure: string | null;
}

export type Said =
  | { kind: 'rows'; rows: Row[] }
  | { kind: 'already'; place: Place; file: string }
  // add and the undo name each file as a shell in the folder of the command takes it.
  | { kind: 'idle'; file: string; fix: string }
  // A hook written, or git told where the hooks are, or both.
  | { kind: 'hooked'; place: 'commit' | 'push'; wrote: string[]; typed: string[]; set: boolean; there: string; add: string[]; executable: string | null }
  | { kind: 'job'; laws: string; file: string; typed: string; branch: string }
  | { kind: 'shown'; into: string; lines: string[] };

const EACH: Record<Place, string> = { commit: 'each commit', push: 'each push', ci: 'each pull request' };
const WHEN: Record<Place, string> = { commit: 'before each commit', push: 'before each push', ci: 'in CI' };
const PLACES = 'lawcheck docs guard says what each one catches';
const HOOKS_PATH = 'core.hooksPath';

function listed(words: string[]): string {
  return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

function missing(rows: Row[]): string[] {
  const off = (place: Place): boolean => rows.some((row) => row.place === place && !row.on);
  return [...(off('commit') ? ['lawcheck guard commit'] : []), ...(off('ci') ? ['lawcheck guard ci --law both'] : [])];
}

function nextOfRows(rows: Row[]): string | null {
  const commands = missing(rows);
  return commands.length === 0 ? null : `${commands.join(', and ')}  (${PLACES})`;
}

function rowLines(rows: Row[]): string[] {
  const on = rows.filter((row) => row.on);
  const first = on.length === 0 ? 'nothing runs lawcheck check by itself here' : `lawcheck check runs by itself here ${listed(on.map(({ place }) => WHEN[place]))}`;
  const lines = rows.map(({ place, on: runs, file, idle, unsure }) => {
    const why = idle ? `  (${file} runs lawcheck check, and git in this clone does not run it)` : '';
    const state = unsure === null ? (runs ? `on   (${file})` : `off${why}`) : `not known  (${file}: ${unsure})`;
    return `${place.padEnd(8)}${state}`;
  });
  return [`lawcheck: ${first}`, '', ...lines];
}

function added(add: string[]): string | null {
  if (add.length === 0) return null;
  const hooks = add.filter((file) => !/\.gitattributes'?$/.test(file));
  const plain = add.filter((file) => !hooks.includes(file));
  const steps = [...(plain.length === 0 ? [] : [`git add ${plain.join(' ')}`]), ...(hooks.length === 0 ? [] : [`git add --chmod=+x ${hooks.join(' ')}`])];
  return `${steps.join(', ')}, then commit ${add.length === 1 ? 'it' : 'them'}`;
}

function undoOf({ typed: wrote, set }: Extract<Said, { kind: 'hooked' }>): string {
  const unset = `git config --local --unset ${HOOKS_PATH}`;
  const remove = wrote.length === 0 ? '' : `delete ${listed(wrote)}`;
  return set ? [unset, ...(remove === '' ? [] : [remove])].join(', and ') : remove;
}

function hookedLines(said: Extract<Said, { kind: 'hooked' }>): string[] {
  const { place, wrote, set, there, executable } = said;
  const told = `set git's ${HOOKS_PATH} to .githooks in this clone`;
  const done = wrote.length === 0 ? `${told}; ${there} was there` : `wrote ${listed(wrote)}${set ? `, and ${told}` : ''}`;
  const clone = set && wrote.length > 0 ? ['', `Each other clone runs lawcheck guard ${place} once, because git copies no hook setting.`] : [];
  const mode = executable === null ? [] : [`note: git starts only a hook that can be executed: chmod +x ${executable}, and git update-index --chmod=+x ${executable}`];
  return [`lawcheck: ${EACH[place]} now runs lawcheck check`, done, ...clone, ...mode, `undo: ${undoOf(said)}`];
}

function nextSaid(said: Said): string | null {
  if (said.kind === 'rows') return nextOfRows(said.rows);
  if (said.kind === 'idle') return said.fix;
  if (said.kind === 'hooked') return added(said.add);
  return said.kind === 'job' ? `commit ${said.typed}` : null;
}

function bodyOf(said: Said): string[] {
  if (said.kind === 'rows') return rowLines(said.rows);
  if (said.kind === 'already') return [`lawcheck: ${EACH[said.place]} runs lawcheck check already, by ${said.file}`];
  if (said.kind === 'idle') return [`lawcheck: ${said.file} runs lawcheck check, and git in this clone does not run it`];
  if (said.kind === 'hooked') return hookedLines(said);
  if (said.kind === 'shown') return [`lawcheck: wrote nothing; add this job to ${said.into}`, '', ...said.lines];
  return [
    `lawcheck: each pull request now runs lawcheck check, by ${said.laws}`,
    `wrote ${said.file}`,
    '',
    `GitHub blocks a merge on it only when the branch rules of ${said.branch} require the check named check.`,
    `undo: delete ${said.typed}`,
  ];
}

export function guardText(said: Said): string {
  const next = nextSaid(said);
  return [...bodyOf(said), ...(next === null ? [] : [...(said.kind === 'rows' ? [''] : []), `next: ${next}`])].join('\n') + '\n';
}

function placeSaid(said: Said): Place | null {
  if (said.kind === 'already' || said.kind === 'hooked') return said.place;
  return said.kind === 'job' || said.kind === 'shown' ? 'ci' : null;
}

function stateOf(said: Said): 'off' | 'on' | 'written' | 'shown' {
  if (said.kind === 'rows') return said.rows.some((row) => row.on) ? 'on' : 'off';
  if (said.kind === 'already') return 'on';
  if (said.kind === 'idle') return 'off';
  return said.kind === 'shown' ? 'shown' : 'written';
}

export function guardJson(said: Said): string {
  const next = nextSaid(said);
  const command = next?.startsWith('lawcheck ') ? (next.split('  (')[0]?.split(', and ')[0] ?? null) : null;
  return documentOf({
    schema: 'lawcheck-guard/0',
    place: placeSaid(said),
    state: stateOf(said),
    wrote: said.kind === 'hooked' ? said.wrote : said.kind === 'job' ? [said.file] : [],
    set: said.kind === 'hooked' && said.set ? `${HOOKS_PATH}=.githooks` : null,
    ...(said.kind === 'rows' ? { places: said.rows.map(({ place, on, file, unsure }) => ({ place, on, file, unsure })) } : {}),
    text: guardText(said),
    next: next === null ? null : { command, text: next },
  });
}
