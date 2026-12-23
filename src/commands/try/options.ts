import type { Law } from '../../core/law/law.js';
import { usage } from '../../core/report/errors.js';
import { numberFlag, textFlag } from '../../steps/opening/args.js';
import type { Arguments } from '../../steps/opening/args.js';
import { fileRule } from '../../steps/opening/file-rule.js';
import type { FileRule } from '../../steps/opening/file-rule.js';

export interface TryOptions {
  id: string;
  words: string[];
  times: number | null;
  maxCalls: number | null;
  dryRun: boolean;
  law: string | null;
  // The rule of --rule-file, whose id then stands in id, and every word is a path.
  ruleFile: FileRule | null;
  types: string[] | null;
  // Given with --rule-file alone: a rule of the law says there what it is about.
  project: boolean;
}

function typesOf(value: string | null): string[] | null {
  if (value === null) return null;
  const ids = value.split(',');
  if (ids.includes('')) throw usage('the flag --types takes the ids of types with a comma between them');
  return [...new Set(ids)];
}

function ruleAndWords(args: Arguments, ruleFile: FileRule | null): { id: string; words: string[] } {
  if (ruleFile !== null) return { id: ruleFile.id, words: args.words };
  const [id, ...words] = args.words;
  if (id === undefined) throw usage('try takes the id of a rule: lawcheck try <rule> [<path or pattern>...]');
  return { id, words };
}

export function tryOptions(args: Arguments): TryOptions {
  const given = textFlag(args, '--rule-file');
  const ruleFile = given === null ? null : fileRule(given);
  const { id, words } = ruleAndWords(args, ruleFile);
  const types = typesOf(textFlag(args, '--types'));
  if (types !== null && words.length > 0) throw usage('name the files by --types or by paths, not both');
  const project = args.flags.has('--project');
  if (project && ruleFile === null) throw usage('--project goes only with --rule-file; a rule of the law says in its scope what it is about');
  if (project && (types !== null || words.length > 0)) throw usage('a rule about the whole project gets every file, so --project goes with no paths and no --types');
  if (ruleFile !== null && !project && types === null && words.length === 0) {
    throw usage('say what to try it on: paths, --types <ids>, or --project for a rule about the whole project');
  }
  const times = numberFlag(args, '--times');
  if (times === 0) throw usage('the flag --times takes a number of at least 1');
  const dryRun = args.flags.has('--dry-run');
  return { id, words, times, maxCalls: numberFlag(args, '--max-calls'), dryRun, law: textFlag(args, '--law'), ruleFile, types, project };
}

// What a command that the user is told to run instead holds besides, so that the same law judges it.
export function givenLawPart(law: string | null): string {
  return law === null ? '' : ' --law <folder>';
}

// Whether the rule gets the whole project. A rule from a file that the law has an entry for is about what that entry says, unless --project says more.
export function isAboutProject(law: Law, { id, words, types, project, ruleFile }: TryOptions): boolean {
  if (project) return true;
  if (law.rules.get(id)?.scope !== 'project') return false;
  if (words.length === 0 && types === null) return true;
  const how = ruleFile === null ? `lawcheck try ${id}` : 'lawcheck try --rule-file <file> --project';
  throw usage(`${id} is about the whole project and gets every file, so it takes no paths and no --types: ${how}`);
}

export function requireFlagsOf({ id, times, maxCalls, dryRun, types, law }: TryOptions, kind: 'script' | 'reviewer'): void {
  if (kind === 'script' && (times !== null || dryRun || maxCalls !== null)) {
    throw usage(`--times, --dry-run and --max-calls go only with a reviewer rule, and ${id} is a script rule`);
  }
  if (kind === 'reviewer' && types !== null) {
    throw usage(`--types goes only with a script rule, since a reviewer rule makes one call for each file you name: lawcheck try ${id} <file>...${givenLawPart(law)}`);
  }
  if (dryRun && maxCalls !== null) throw usage('--max-calls does not go with --dry-run, which makes no call');
}
