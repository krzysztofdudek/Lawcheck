import type { Law } from '../law/law.js';
import type { Kinds } from '../law/rule-files.js';
import type { TypedFile } from '../law/typing.js';
import { WHY } from '../report/codes.js';
import type { FindingCode } from '../report/codes.js';
import { LAW } from '../report/paths.js';
import type { Finding, Report, Unresolved, WaiverEntry } from '../report/shapes.js';
import { sortFindings } from '../report/sorting.js';
import { NO_FILE } from '../rule-answers/shapes.js';
import type { RawFinding } from '../rule-answers/shapes.js';
import type { Forbidden } from '../uses/judge-uses.js';
import type { NotRead } from '../uses/not-read.js';
import { waive } from '../waivers/waivers.js';
import type { Waiver, WaiversRead } from '../waivers/waivers.js';
import { withAmount } from '../text/numbers.js';
import { present } from '../text/present.js';

export interface BuiltIn {
  code: 'not-reviewed' | 'too-large-to-review';
  rule: string;
  file: string;
  message: string;
}

export interface UsesRead {
  forbidden: Forbidden[];
  notRead: NotRead[];
  unresolved: Unresolved[];
}

export interface JudgedRun {
  law: Law;
  files: TypedFile[];
  reviewers: Kinds['reviewers'];
  changed: Set<string>;
  base: string | null;
  mode: Report['mode'];
  strict: boolean;
  // A run by a law that is not in force records nothing, so a missing review is a warning, as for named files.
  unrecorded?: boolean;
  // The script rules that crashed, whose waivers cannot be judged.
  crashed?: Set<string>;
}

// What the rules about the whole project found, with the waivers and the type of each file they name.
export interface ProjectFound {
  raw: RawFinding[];
  waiversOf: Map<string, Waiver[]>;
  typeOf: Map<string, string>;
}

export interface FoundInRun {
  project?: ProjectFound | undefined;
  raw: RawFinding[];
  builtIn: BuiltIn[];
  uses: UsesRead;
  untyped: { file: string; message: string }[];
  waiversOf: Map<string, WaiversRead>;
  added: Set<Waiver> | null;
}

interface PlacedAt {
  rule: string | null;
  file: string;
  line?: number;
  message: string;
  // The message to compare with the base, where it is not the one to show.
  said?: string;
  amount?: number;
  stops: boolean;
  type?: string;
  debt?: boolean;
  project?: Finding['project'];
}

type Placed = PlacedAt & ({ code: FindingCode; why?: undefined } | { code: string; why: string });

// Counts in each waiver the findings it drops, so waiversOf is changed.
export function judge(run: JudgedRun, found: FoundInRun): Report {
  const places = new Places(run);
  placeRules(places, run, found);
  if (found.project !== undefined) placeProject(places, run, found, found.project);
  placeUses(places, run, found);
  const { waiversOf, added } = found;
  const waivers = run.files.flatMap(({ path }) => placeWaivers(places, run, { file: path, read: present(waiversOf.get(path)), added }));
  return {
    mode: run.mode,
    base: run.base,
    changed: run.changed.size,
    findings: sortFindings(places.change),
    debt: sortFindings(places.debts),
    notRead: { files: filesNotRead(found.uses), findings: sortFindings(places.notRead) },
    waivers,
    unresolved: found.uses.unresolved,
  };
}

function filesNotRead({ notRead }: UsesRead): number {
  let files = 0;
  for (const one of notRead) if (one.debt) files += one.files;
  return files;
}

class Places {
  readonly change: Finding[] = [];
  readonly debts: Finding[] = [];
  readonly notRead: Finding[] = [];
  private readonly typeOf: Map<string, string>;

  constructor(private readonly run: JudgedRun) {
    this.typeOf = new Map(run.files.map((file) => [file.path, file.type.id]));
  }

  isDebt(file: string): boolean {
    return !this.run.changed.has(file);
  }

  place(placed: Placed): void {
    const { code, rule, file, line, message, amount, stops, type = present(this.typeOf.get(file)), debt = this.isDebt(file) } = placed;
    const why = placed.why === undefined ? WHY[placed.code] : placed.why;
    const severity = stops && (!debt || this.run.strict) ? 'error' : 'warning';
    const at = line === undefined ? { file } : { file, line };
    const said = placed.said === undefined ? {} : { said: placed.said };
    const number = amount === undefined ? {} : { amount };
    const outside = code === 'uses-not-read' ? this.notRead : this.debts;
    const about = placed.project === undefined ? {} : { project: placed.project };
    (debt ? outside : this.change).push({ code, rule, severity, debt, ...at, type, message, ...number, ...said, ...about, why });
  }
}

function placeRules(places: Places, judged: JudgedRun, { raw, builtIn, waiversOf }: FoundInRun): void {
  const { law, mode, unrecorded = false } = judged;
  const enforced = (rule: string) => present(law.rules.get(rule)).status === 'enforced';
  for (const { rule, file, line, message: written, amount } of raw) {
    if (line !== undefined && waive(present(waiversOf.get(file)).waivers, rule, line)) continue;
    const said = { message: withAmount(written, amount), said: written };
    places.place({ code: rule, rule, file, line, ...said, amount, stops: enforced(rule), why: present(law.rules.get(rule)).why });
  }
  const blocks = mode !== 'paths' && !unrecorded;
  for (const { code, rule, file, message } of builtIn) places.place({ code, rule, file, message, stops: blocks && enforced(rule) });
}

// A finding of a rule about the whole project is no debt, whoever broke the rule. One that names no file stands at the rule's line of the law. In a file of the run its waivers are those the run counts.
function placeProject(places: Places, { law }: JudgedRun, { waiversOf }: FoundInRun, project: ProjectFound): void {
  for (const { rule, file, line, message: written, amount } of project.raw) {
    const waivers = waiversOf.get(file)?.waivers ?? project.waiversOf.get(file) ?? [];
    if (line !== undefined && waive(waivers, rule, line)) continue;
    const { status, why, line: ruleLine } = present(law.rules.get(rule));
    const ofFile = { file, line, type: project.typeOf.get(file) ?? '', project: 'file' as const };
    const at = file === NO_FILE ? { file: LAW, line: ruleLine, type: '', project: 'whole' as const } : ofFile;
    places.place({ code: rule, rule, ...at, message: withAmount(written, amount), amount, stops: status === 'enforced', debt: false, why });
  }
}

function placeUses(places: Places, { mode }: JudgedRun, { uses, untyped, waiversOf }: FoundInRun): void {
  for (const { file, line, message } of uses.forbidden) {
    if (waive(present(waiversOf.get(file)).waivers, 'forbidden-use', line)) continue;
    places.place({ code: 'forbidden-use', rule: null, file, line, message, stops: true });
  }
  for (const { file, message } of untyped) places.place({ code: 'untyped-file', rule: null, file, type: '', message, stops: true });
  for (const { type, debt, message } of uses.notRead) {
    places.place({ code: 'uses-not-read', rule: null, file: LAW, line: type.line, type: type.id, message, debt, stops: false });
  }
}

interface WaiversOfFile {
  file: string;
  read: WaiversRead;
  added: Set<Waiver> | null;
}

const coverOf = ({ rule, covers }: Waiver): string => `${rule} ${covers}`;

// The first waiver of each rule and line that dropped a finding.
function usedWaivers(waivers: Waiver[]): Map<string, Waiver> {
  const used = new Map<string, Waiver>();
  for (const waiver of waivers) if (waiver.waived > 0 && !used.has(coverOf(waiver))) used.set(coverOf(waiver), waiver);
  return used;
}

function unusedMessage(waiver: Waiver, used: Map<string, Waiver>): { message: string; said: string } {
  const taken = used.get(coverOf(waiver));
  const because = taken === undefined ? '' : `; the waiver on line ${taken.line} already drops the findings of that line`;
  const said = `the waiver of '${waiver.rule}' drops no finding`;
  return { message: `${said}${because}`, said };
}

function placeWaivers(places: Places, { law, mode, reviewers, crashed }: JudgedRun, { file, read, added }: WaiversOfFile): WaiverEntry[] {
  for (const { code, line, message } of read.problems) places.place({ code, rule: null, file, line, message, stops: true });
  const used = usedWaivers(read.waivers);
  return read.waivers.map((waiver) => {
    const { line, rule, waived, reason } = waiver;
    // A rule about the whole project does not run for named files, so nothing says there what its waiver drops.
    const hasRun = !reviewers.has(rule) && crashed?.has(rule) !== true && (mode !== 'paths' || law.rules.get(rule)?.scope !== 'project');
    if (waived === 0 && hasRun) {
      places.place({ code: 'waiver-unused', rule: null, file, line, ...unusedMessage(waiver, used), stops: false });
    }
    return { file, line, rule, debt: places.isDebt(file), waived, reason, added: added === null ? null : added.has(waiver) };
  });
}
