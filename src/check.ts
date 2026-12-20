import { join } from 'node:path';
import { nestedReason, nestedRepositories, repositoryHolding } from './files.js';
import { lawChangeLine } from './core/law/difference.js';
import { compilePattern } from './core/law/glob.js';
import { patternFor } from './core/law/law.js';
import type { Law } from './core/law/law.js';
import { listInForce } from './core/law/may-use.js';
import type { Kinds } from './core/law/rule-files.js';
import { filesOfTypes } from './core/law/typing.js';
import type { Read, TypedFile } from './core/law/typing.js';
import { WHY } from './core/report/codes.js';
import type { FindingCode } from './core/report/codes.js';
import { Stop } from './core/report/errors.js';
import { RUN_FINDINGS, RUN_MESSAGE_CHARS, USES_FILE_BYTES } from './core/report/limits.js';
import { LAW, RULES_DIR, VERDICTS, touchesLaw } from './core/report/paths.js';
import type { ErrorItem, Finding, Next, Report, Unresolved, WaiverEntry } from './core/report/shapes.js';
import { sortFindings } from './core/report/sorting.js';
import { decode, isBinary, splitLines } from './core/text/lines.js';
import { count, mib, plural, points } from './core/text/numbers.js';
import { comparePaths } from './core/text/order.js';
import { hide, SIGNING_KEY } from './keys.js';
import type { ReviewerConfig } from './config.js';
import { addedWaiversLine, blocking, fixNext } from './output.js';
import { cleanMessage } from './prompt.js';
import type { AnswerFinding } from './prompt.js';
import { createProvider } from './providers/index.js';
import { ownersOf, readerOf, readUses, ruleReads, siblingsOf } from './readers.js';
import type { ScriptView } from './readers.js';
import { atBase, kindsAt, lawAt, lawChanges, localConfigOfChange, packagesOfChange, writeRules } from './lawchange.js';
import type { LawAt } from './lawchange.js';
import { call, preflight, reviewOf } from './review.js';
import type { Ask, ReviewRun } from './review.js';
import { FindingBudget, guardRunner, outcomeError, resolveCompanions, rulesDeadline, runRules, slowMessage, tooManyFindings } from './rules.js';
import type { Companions, CompanionRun, CopyOfRules, RawFinding } from './rules.js';
import { bytesOf, fromCwd, loadConfig, loadLaw, loadRuleFiles, locate, requireGit, selectTargets, stopped, theChange, typingErrors, workFiles } from './setup.js';
import { judgeUses, notRead } from './uses.js';
import type { Forbidden, NotRead, Target } from './uses.js';
import type { CheckContext } from './args.js';
import { countPasses, FULL_NEXT, readPasses, signingKey, Unwritable, VerdictsFull, VerdictsUnreadable, VerdictWriter } from './verdicts.js';
import type { Passes, Signer } from './verdicts.js';
import { addedWaivers, parseWaivers, waivable, waive, waiversIn } from './waivers.js';
import { step } from './progress.js';
import type { Waiver } from './waivers.js';

export { findRoot } from './setup.js';

export interface CheckOptions {
  full: boolean;
  strict?: boolean;
  base: string | null;
  lawFrom?: string | null;
  review?: boolean;
  again?: boolean;
  maxCalls?: number | null;
  paths?: string[];
}

export type CheckOutcome = { errors: ErrorItem[]; calls?: number } | { report: Report };

export async function check(options: CheckOptions, context: CheckContext): Promise<CheckOutcome> {
  return stopped(async () => {
    const root = locate(context.cwd);
    requireGit(root);
    const from = typeof options.lawFrom === 'string' ? lawAt(root, options.lawFrom) : null;
    const law = from === null ? loadLaw(root) : from.law;
    const config = from === null ? loadConfig(root) : from.config;
    const { listed, files, read, kinds } = from === null ? loadRuleFiles(root, law, false) : rulesOf(root, from);
    const named = options.paths !== undefined && options.paths.length > 0;
    const chosen = named ? selectTargets(root, context.cwd, options.paths!, files, (path) => isBinary(bytesOf(read, path)), true) : null;
    const { typed, untyped, errors } = typingErrors(root, law, files, read, kinds.unreadable);
    if (errors.length > 0) throw new Stop(errors);
    const elsewhere = named ? inOtherRepositories(root, context.cwd, options.paths!, chosen!, listed) : [];
    const loads = kinds.scripts.size > 0 || [...kinds.reviewers.values()].some((reviewer) => reviewer.companion !== null);
    const copy = from !== null && loads ? writeRules(root, from) : null;
    try {
      const ofCopy: CopyOfRules | undefined = copy === null ? undefined : { folder: copy.folder, ref: from!.ref, again: againCommand(options) };
      return { report: await checkAt(root, options, context, { law, config, listed, files, read, kinds, typed, untyped, chosen, elsewhere, modules: copy?.folder ?? root, copy: ofCopy }) };
    } finally {
      copy?.release();
    }
  });
}

function againCommand(options: CheckOptions): string {
  return `lawcheck check${options.full ? ' --full' : ''}${options.strict === true ? ' --strict' : ''}${options.review === true ? ' --review' : ''}${options.base === null ? '' : ` --base ${hide(options.base)}`} --law-from ${hide(options.lawFrom!)}`;
}

function rulesOf(root: string, from: LawAt): { listed: Set<string>; files: string[]; read: Read; kinds: Kinds } {
  const work = workFiles(root);
  localConfigOfChange(root, work.listed);
  packagesOfChange(work.listed, from.ref);
  return { ...work, kinds: kindsAt(from, work.files, work.read).kinds };
}

interface Front {
  law: Law;
  listed: Set<string>;
  elsewhere: string[];
  config: ReviewerConfig;
  files: string[];
  read: Read;
  kinds: Kinds;
  typed: TypedFile[];
  untyped: string[];
  chosen: string[] | null;
  modules: string;
  copy?: CopyOfRules;
}

// Every step ends the run by throwing Stop, so the first fault met is the one the run reports.
async function checkAt(root: string, options: CheckOptions, context: CheckContext, front: Front): Promise<Report> {
  const { law, config, files, read, kinds, typed, chosen } = front;
  const named = chosen !== null;
  const { base, changed } = named ? { base: null, changed: new Set(chosen) } : theChange(root, files, options.base, context.env, options.full);
  const lawChanged = base !== null && [...changed].some(touchesLaw);

  const run = options.full ? typed : typed.filter((file) => changed.has(file.path));
  run.sort((a, b) => comparePaths(a.path, b.path));
  const untyped = (options.full ? front.untyped : front.untyped.filter((path) => changed.has(path))).map((path) => ({ file: path, message: untypedMessage(law, path) }));
  const filesOf = filesOfTypes(typed, law);
  const budget = new FindingBudget();
  const spend = (path: string, findings: number, chars: number, calls = 0): void => {
    if (budget.addAt(findings, chars)) throw new Stop([tooManyAt(path, budget)], calls);
  };
  const deadline = rulesDeadline();
  const reads = ruleReads({ root, files, ...ownersOf(files, read, typed) });
  const tasks = [...kinds.scripts]
    .map((rule) => ({ rule, files: run.filter((file) => file.rules.includes(rule)) }))
    .filter(({ files: bound }) => bound.length > 0)
    .map(({ rule, files: bound }) => ({
      rule,
      task: {
        run: { root, rule, ruleFile: join(front.modules, `${RULES_DIR}${rule}.mjs`), files: bound, filesOf, budget, signal: deadline.signal, serve: reads(bound, `the script rule ${rule}`) },
        notStarted: () => (deadline.signal.aborted ? { slow: slowMessage('not started') } : null),
      },
    }));
  const paired = [...kinds.reviewers].filter(([, reviewer]) => reviewer.companion !== null).map(([rule]) => ({ rule, files: run.filter((file) => file.rules.includes(rule)) })).filter(({ files: bound }) => bound.length > 0);
  if (tasks.length > 0 || paired.length > 0) guardRunner(root);
  const companionRun = { root, modules: front.modules, files, read, filesOf, serve: reads, signal: deadline.signal, copy: front.copy };
  const raw: RawFinding[] = [];
  let companions: Companions;
  try {
    const ran = await runRules(tasks.map(({ task }) => task));
    const crashes: ErrorItem[] = [];
    for (const [at, { rule }] of tasks.entries()) {
      const outcome = ran[at]!;
      if ('findings' in outcome) for (const finding of outcome.findings) raw.push(finding);
      else crashes.push(outcomeError(`${RULES_DIR}${rule}.mjs`, outcome, front.copy));
    }
    if (crashes.length > 0) {
      throw new Stop(crashes);
    }
    if (budget.passed()) throw new Stop(tooManyFindings(budget));
    companions = await resolveCompanions(companionRun, kinds.reviewers, paired);
  } finally {
    deadline.clear();
  }

  const uses = await readTheUses(root, files, read, typed, run, changed);
  const byFile = new Map<string, { count: number; chars: number }>();
  const tally = (path: string, text: string) => {
    const own = byFile.get(path) ?? { count: 0, chars: 0 };
    byFile.set(path, { count: own.count + 1, chars: own.chars + points(text) });
  };
  for (const item of uses.forbidden) tally(item.file, item.message);
  for (const item of uses.unresolved) tally(item.file, item.what);
  for (const item of uses.notRead) tally(LAW, item.message);
  for (const item of uses.tooLarge) tally(item.file, item.message);
  for (const item of untyped) tally(item.file, item.message);
  for (const path of [...byFile.keys()].sort(comparePaths)) {
    const own = byFile.get(path)!;
    spend(path, own.count, own.chars);
  }

  const ruleIds = waivable(law);
  const waiversOf = new Map<string, WaiversRead>();
  for (const file of run) {
    const parsed = waiversIn(file, ruleIds);
    waiversOf.set(file.path, parsed);
    let chars = 0;
    for (const problem of parsed.problems) chars += points(problem.message);
    for (const waiver of parsed.waivers) chars += points(waiver.reason);
    spend(file.path, parsed.problems.length + parsed.waivers.length, chars);
  }
  const review = `lawcheck check${options.strict === true ? ' --strict' : ''} --review${options.base === null ? '' : ` --base ${hide(options.base)}`}${typeof options.lawFrom === 'string' ? ` --law-from ${hide(options.lawFrom)}` : ''}`;
  const cap = options.maxCalls ?? config.maxCalls;

  const reviews: ReviewRun = { root, law, config, reviewers: kinds.reviewers, companions };
  const roomOf = () => verdictRoom(reviews, typed, companionRun);
  let verdicts: Passes;
  try {
    verdicts = readPasses(root, law.signers);
  } catch (error) {
    if (!(error instanceof VerdictsUnreadable) || !error.cause.startsWith('it holds more')) throw error;
    throw new Stop([{ code: 'file-unreadable', file: VERDICTS, line: null, message: `the file cannot be read (${error.cause}); ${await roomOf()}`, next: FULL_NEXT }]);
  }
  const asks: Ask[] = [];
  const builtIn: BuiltIn[] = [];
  const reviewerRaw = (file: string, rule: string, findings: AnswerFinding[], calls = 0) => {
    let chars = 0;
    for (const finding of findings) chars += points(finding.message);
    spend(file, findings.length, chars, calls);
    for (const finding of findings) {
      const item: RawFinding = { rule, file, message: cleanMessage(finding.message) };
      if (finding.line !== null) item.line = finding.line;
      raw.push(item);
    }
  };
  for (const file of run) {
    const bound = file.rules.filter((rule) => kinds.reviewers.has(rule)).sort(comparePaths);
    const reviewed = { path: file.path, text: file.text, waivers: waiversOf.get(file.path)!.waivers };
    for (const rule of bound) {
      const review = reviewOf(reviews, reviewed, rule).state(verdicts, options.again);
      if (review.state === 'failed') reviewerRaw(file.path, rule, review.findings);
      if (review.state === 'not-reviewed') asks.push(review.ask);
      if (review.state === 'too-large') {
        builtIn.push({
          code: 'too-large-to-review',
          rule,
          file: file.path,
          message: `the prompt for ${rule} holds ${review.characters} characters; reviewer.max_chars is ${config.maxChars}`,
        });
      }
    }
  }

  let callsMade = 0;
  let passesRecorded = 0;
  let missing = asks;
  if (options.review && asks.length > 0) {
    const provider = createProvider(config, context.env);
    const signing = law.signers === null ? { signer: null } : signerOf(law.signers, context.env, review);
    const blocked = [...preflight(provider, config, cap, asks.length, review), ...('problem' in signing ? [signing.problem] : [])];
    if (blocked.length > 0 || 'problem' in signing) throw new Stop(blocked);
    const writer = new VerdictWriter(root, signing.signer);
    try {
      writer.ready(asks.map((ask) => ask.rule));
    } catch (error) {
      if (!(error instanceof VerdictsFull)) throw error;
      throw new Stop([{ code: 'file-unwritable', file: VERDICTS, line: null, message: `cannot be written (${error.cause}); ${await roomOf()}`, next: FULL_NEXT }]);
    }
    context.warn?.(`lawcheck: ${plural(asks.length, 'reviewer call')} to ${config.provider}`);
    let result: Awaited<ReturnType<typeof call>>;
    try {
      result = await call(asks, provider!, writer, { cap, parallel: config.parallel, timeoutSeconds: config.timeout });
    } catch (error) {
      if (!(error instanceof Unwritable)) throw error;
      const room = error instanceof VerdictsFull ? `; ${await roomOf()}` : '';
      throw new Stop([{ code: 'file-unwritable', file: error.path, line: null, message: `cannot be written (${error.cause}), so the answers of the reviewer calls this run made are lost${room}`, ...(error.next === null ? {} : { next: error.next }) }]);
    }
    callsMade = result.sent;
    if (result.failed.length > 0) {
      const again = 'run the same command again; what was answered is kept, so it asks only the rest';
      throw new Stop(
        result.failed.map((f) => ({ code: f.code, file: f.ask.file, line: null, message: f.message, ...(f.fix === undefined ? {} : { next: `${f.fix}, then ${again}` }) })),
        callsMade,
      );
    }
    for (const { ask, findings } of result.answered) reviewerRaw(ask.file, ask.rule, findings, callsMade);
    passesRecorded = writer.added;
    missing = [];
  }
  for (const ask of missing) {
    const message = verdicts.uncounted(`${ask.key} ${ask.rule}`) ? `${ask.rule} has a pass for this content that no signer of the law signed` : `${ask.rule} has no verdict for this content`;
    spend(ask.file, 1, points(message));
    builtIn.push({ code: 'not-reviewed', rule: ask.rule, file: ask.file, message });
  }

  step('judging the findings');
  const added = base === null ? null : addedInChange(root, base, run, changed, waiversOf, ruleIds);
  const report = judge(
    { law, files: run, reviewers: kinds.reviewers, changed, base, mode: named ? 'paths' : options.full ? 'full' : 'change', strict: options.strict === true },
    { raw, builtIn, uses, untyped, waiversOf, added },
  );
  report.reviews = {
    missing: [...report.findings, ...report.debt].filter((f) => f.code === 'not-reviewed').length,
    calls_made: callsMade,
    passes_recorded: passesRecorded,
  };
  report.next = nextOf(report, config, cap, review);
  report.lawChanged = lawChanged;
  const notes: string[] = [];
  if (lawChanged) {
    const told = lawChanges(root, base!, files, changed);
    const from = typeof options.lawFrom === 'string' ? options.lawFrom : null;
    if (!options.full && from === null) notes.push(`note: the law changed in this change; lawcheck check --full${options.base === null ? '' : ` --base ${options.base}`} shows what it finds in the rest of the code`);
    if (told.length > 0) {
      report.lawChanges = told;
      notes.push(lawChangeLine(told, from === null ? 'this change edits the law that judges it' : `this change edits its own law, and the law of ${from} judged it`));
    }
  }
  const addedLine = addedWaiversLine(report.waivers);
  if (addedLine !== null) notes.push(addedLine);
  if (!named) {
    const unseen = unseenRepositories(root, front.listed, law);
    if (unseen !== null) notes.push(unseen);
  }
  notes.push(...front.elsewhere);
  report.note = notes.length === 0 ? null : notes.join('\n');
  return report;
}

// A run that records a pass the law would not count pays for calls that leave every file not-reviewed, so the key is checked before the first call.
function signerOf(signers: ReadonlyMap<string, string>, env: NodeJS.ProcessEnv, review: string): { signer: Signer } | { problem: ErrorItem } {
  const refused = (message: string, next: string): { problem: ErrorItem } => ({ problem: { code: 'not-a-signer', file: null, line: null, message, next: `${next}, then run ${review}` } });
  const setIt = `ask the user to set ${SIGNING_KEY} to the signing key of a signer that .lawcheck/law.yaml names`;
  const text = env[SIGNING_KEY] ?? '';
  if (text === '') return refused(`the law names signers and ${SIGNING_KEY} is not set, so this run could record no pass that counts`, setIt);
  const own = signingKey(text);
  if (own === null) return refused(`${SIGNING_KEY} holds no Ed25519 signing key: it takes 43 characters of base64url`, setIt);
  const name = [...signers].find(([, key]) => key === own.publicKey)?.[0];
  if (name === undefined) return refused(`the key in ${SIGNING_KEY} belongs to no signer of the law; its public key is ${own.publicKey}`, `ask the user whether to add a signer with this public key to signers in .lawcheck/law.yaml, or to set ${SIGNING_KEY} to the key of a signer the law names`);
  return { signer: { name, key: own.key } };
}

// A waiver is read only in a file whose type takes waivers, so a marker in a file no type takes, or one under ignored, waives nothing and is not named; the law-change note names the pattern that put the file there.
function addedInChange(root: string, base: string, run: TypedFile[], changed: Set<string>, waiversOf: Map<string, { waivers: Waiver[] }>, ruleIds: Set<string>): Set<Waiver> | null {
  const read = atBase(root, base);
  if (read === null) return null;
  const added = new Set<Waiver>();
  const waived = run.filter((file) => waiversOf.get(file.path)!.waivers.length > 0 && changed.has(file.path));
  const atFork = read(waived.map((file) => file.path));
  for (const file of waived) {
    const now = waiversOf.get(file.path)!.waivers;
    const bytes = atFork.get(file.path) ?? null;
    const lines = bytes === null || isBinary(bytes) ? [] : splitLines(decode(bytes));
    for (const waiver of addedWaivers(now, file.lines, parseWaivers(lines, ruleIds).waivers, lines)) added.add(waiver);
  }
  return added;
}

// A named path below a submodule or a repository of its own selects nothing, and the note says why rather than a bare count of 0.
function inOtherRepositories(root: string, cwd: string, words: string[], chosen: string[], listed: Set<string>): string[] {
  const notes: string[] = [];
  for (const word of words) {
    let path: string;
    try {
      path = fromCwd(root, cwd, word);
    } catch {
      continue;
    }
    const nested = repositoryHolding(root, path, listed);
    if (nested !== null && !chosen.includes(path)) notes.push(`note: ${path} ${nestedReason(nested).replace(/^it /, '')}`);
  }
  return notes;
}

// A type whose paths reach into a submodule or a repository of its own judges none of its files, and saying so is the one sign of it (stress finding S1-9).
function unseenRepositories(root: string, listed: Set<string>, law: Law): string | null {
  const plain = law.types.flatMap((type) => type.paths.filter((pattern) => !pattern.startsWith('!'))).map(compilePattern);
  const reached = nestedRepositories(root, listed).filter(({ dir }) => plain.some((pattern) => pattern.reaches(`${dir}/`)));
  if (reached.length === 0) return null;
  const named = reached.slice(0, 3).map(({ dir, submodule }) => `${dir} (${submodule ? 'a submodule' : 'a repository of its own'})`);
  const more = reached.length > 3 ? ` and ${reached.length - 3} more` : '';
  return `note: the paths of a type reach into ${named.join(', ')}${more}; Lawcheck does not look into another repository, so no file there is judged`;
}

// What the reviews of this tree need of a full verdicts file, worked out with no call: its passes, those the files of the tree need, and the calls a review of every file of the law would take.
async function verdictRoom(reviews: ReviewRun, typed: TypedFile[], run: CompanionRun): Promise<string> {
  const { root, law, reviewers } = reviews;
  const paired = [...reviewers].filter(([, reviewer]) => reviewer.companion !== null).map(([rule]) => ({ rule, files: typed.filter((file) => file.rules.includes(rule)) })).filter(({ files }) => files.length > 0);
  // The run guarded the runner only for the files it judges, and this counts every file of the law, so a run that judged none of a companion's files has not guarded it.
  if (paired.length > 0) guardRunner(root);
  const every = { ...reviews, companions: await resolveCompanions({ ...run, signal: undefined }, reviewers, paired) };
  const needed = new Set<string>();
  const ruleIds = waivable(law);
  for (const file of typed) {
    const bound = file.rules.filter((rule) => reviewers.has(rule));
    if (bound.length === 0) continue;
    const reviewed = { path: file.path, text: file.text, waivers: waiversIn(file, ruleIds).waivers };
    for (const rule of bound) needed.add(reviewOf(every, reviewed, rule).pair);
  }
  const counted = countPasses(root, needed);
  return `of its ${count(counted.held)} ${counted.held === 1 ? 'pass' : 'passes'} the files of this tree need ${count(counted.needed)}, and a review of every file of this law would take ${plural(needed.size, 'reviewer call')}`;
}

function tooManyAt(path: string, budget: FindingBudget): ErrorItem {
  return {
    code: 'too-many-findings',
    file: path,
    line: null,
    message: `brings the findings of this run to ${count(budget.total)} with ${count(budget.chars)} characters of message, more than the ${count(RUN_FINDINGS)} findings with ${count(RUN_MESSAGE_CHARS)} characters one run may hold`,
    next: `narrow the types whose files bring so many findings, then run lawcheck check`,
  };
}

function untypedMessage(law: Law, path: string): string {
  return `the file lies under required (${patternFor(law.required, path)}) and no type of the law takes it`;
}

interface UsesRead {
  forbidden: Forbidden[];
  notRead: NotRead[];
  unresolved: Unresolved[];
  tooLarge: { file: string; message: string; type: string }[];
}

async function readTheUses(
  root: string,
  files: string[],
  read: Read,
  typed: TypedFile[],
  run: TypedFile[],
  changed: Set<string>,
): Promise<UsesRead> {
  const out: UsesRead = { forbidden: [], notRead: [], unresolved: [], tooLarge: [] };
  const siblings = siblingsOf(files);
  const toRead: { path: string; view: ScriptView | null }[] = [];
  const unread: { path: string; type: TypedFile['type']; debt: boolean }[] = [];
  for (const file of run) {
    if (listInForce(file.type) === null) continue;
    const reader = readerOf(file.path, file.text, siblings);
    if (reader.reader) toRead.push({ path: file.path, view: reader.view });
    else unread.push({ path: file.path, type: file.type, debt: !changed.has(file.path) });
  }
  out.notRead = notRead(unread);
  if (toRead.length === 0) return out;

  const typedByPath = new Map(typed.map((file) => [file.path, file]));
  const { bytes, ownerOf } = ownersOf(files, read, typed);
  const outcome = await readUses({ root, files, bytes, ownerOf, read: toRead });
  if ('error' in outcome) throw new Stop([outcome.error]);
  for (const { path, bytes, uses } of outcome.skipped) {
    const size = `the file holds ${count(bytes)} bytes, more than the ${mib(USES_FILE_BYTES)} a file whose uses are read may hold`;
    const message = uses ? `its uses are not read: ${size}` : `the uses of it are not judged: it is read for what it declares, and ${size}`;
    out.tooLarge.push({ file: path, message, type: typedByPath.get(path)?.type.id ?? '' });
  }

  const targetOf = (path: string): Target => {
    const file = typedByPath.get(path);
    if (file !== undefined) return { kind: 'typed', type: file.type };
    return ownerOf(path) === '#binary' ? { kind: 'binary' } : { kind: 'untyped' };
  };
  for (const file of run) {
    const found = outcome.uses.get(file.path);
    if (found === undefined) continue;
    const judged = judgeUses(file.path, file.type, found, targetOf);
    for (const item of judged.forbidden) out.forbidden.push(item);
    const debt = !changed.has(file.path);
    for (const item of judged.unresolved) out.unresolved.push({ ...item, debt });
  }
  out.unresolved.sort((a, b) => comparePaths(a.file, b.file) || a.line - b.line || comparePaths(a.what, b.what));
  return out;
}

function nextOf(report: Report, config: ReviewerConfig, cap: number, review: string): Next | null {
  const stopping = blocking(report);
  if (stopping.length === 0) return null;
  const other = stopping.find((f) => f.code !== 'not-reviewed');
  if (other !== undefined) return { command: null, text: fixNext(other) };
  const count = stopping.filter((f) => f.code === 'not-reviewed').length;
  if (config.provider === null) {
    return { command: null, text: `ask the user to set reviewer.provider and reviewer.model in .lawcheck/config.yaml, then run ${review}` };
  }
  if (count > cap) {
    return { command: null, text: `${count} reviewer calls are needed and reviewer.max_calls is ${cap}; raising the limit is the user's decision` };
  }
  return { command: review, text: `${review}  (${plural(count, 'reviewer call')})` };
}

interface BuiltIn {
  code: 'not-reviewed' | 'too-large-to-review';
  rule: string;
  file: string;
  message: string;
}

type WaiversRead = ReturnType<typeof waiversIn>;

interface Judged {
  law: Law;
  files: TypedFile[];
  reviewers: Kinds['reviewers'];
  changed: Set<string>;
  base: string | null;
  mode: Report['mode'];
  strict: boolean;
}

interface FoundIn {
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
  // Whether the finding stops a run when its file is in the change; as debt it then stops only a strict run.
  stops: boolean;
  // What a finding says when it does not follow from its file and its code.
  type?: string;
  debt?: boolean;
}

// A built-in code has its why in the table of codes; the finding of a rule brings its own.
type Placed = PlacedAt & ({ code: FindingCode; why?: undefined } | { code: string; why: string });

function judge(run: Judged, found: FoundIn): Report {
  const { law, changed, strict, mode } = run;
  const { uses, waiversOf } = found;
  const typeOf = new Map(run.files.map((file) => [file.path, file.type.id]));
  const enforced = (rule: string) => law.rules.get(rule)!.status === 'enforced';
  const isDebt = (file: string) => !changed.has(file);
  const change: Finding[] = [];
  const debts: Finding[] = [];
  const place = (placed: Placed): void => {
    const { code, rule, file, line, message, stops, type = typeOf.get(file)!, debt = isDebt(file) } = placed;
    const why = placed.why === undefined ? WHY[placed.code] : placed.why;
    const severity = stops && (!debt || strict) ? 'error' : 'warning';
    (debt ? debts : change).push({ code, rule, severity, debt, file, ...(line === undefined ? {} : { line }), type, message, why });
  };

  for (const { rule, file, line, message } of found.raw) {
    if (line !== undefined && waive(waiversOf.get(file)!.waivers, rule, line)) continue;
    place({ code: rule, rule, file, line, message, stops: enforced(rule), why: law.rules.get(rule)!.why });
  }
  for (const { code, rule, file, message } of found.builtIn) place({ code, rule, file, message, stops: enforced(rule) && mode !== 'paths' });
  for (const { file, line, message } of uses.forbidden) {
    if (waive(waiversOf.get(file)!.waivers, 'forbidden-use', line)) continue;
    place({ code: 'forbidden-use', rule: null, file, line, message, stops: true });
  }
  for (const { file, type, message } of uses.tooLarge) {
    if (isDebt(file) && mode !== 'full') continue;
    place({ code: 'uses-not-read', rule: null, file, type, message, stops: true });
  }
  for (const { file, message } of found.untyped) place({ code: 'untyped-file', rule: null, file, type: '', message, stops: true });
  for (const { type, debt, message } of uses.notRead) place({ code: 'uses-not-read', rule: null, file: LAW, line: type.line, type: type.id, message, debt, stops: false });

  const waivers: WaiverEntry[] = [];
  for (const { path: file } of run.files) {
    const { waivers: valid, problems } = waiversOf.get(file)!;
    for (const { code, line, message } of problems) place({ code, rule: null, file, line, message, stops: true });
    for (const waiver of valid) {
      waivers.push({ file, line: waiver.line, rule: waiver.rule, debt: isDebt(file), waived: waiver.waived, reason: waiver.reason, added: found.added === null ? null : found.added.has(waiver) });
      if (waiver.waived === 0 && !run.reviewers.has(waiver.rule)) {
        const taken = valid.find((other) => other !== waiver && other.rule === waiver.rule && other.covers === waiver.covers && other.waived > 0);
        const because = taken === undefined ? '' : `; the waiver on line ${taken.line} already drops the findings of that line`;
        place({ code: 'waiver-unused', rule: null, file, line: waiver.line, message: `the waiver of '${waiver.rule}' drops no finding${because}`, stops: false });
      }
    }
  }

  return {
    mode,
    base: run.base,
    changed: changed.size,
    findings: sortFindings(change),
    debt: sortFindings(debts),
    waivers,
    unresolved: uses.unresolved,
  };
}
