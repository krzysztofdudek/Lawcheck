import { errorItem } from '../../core/report/errors.js';
import type { Classification, CsharpExtract, DetectedDep, FileView, TargetHint } from '@chrisdudek/runes/relations';
import { firstLine } from '../../core/text/lines.js';
import type { ReadInPart } from '../../core/uses/not-read.js';
import type { Answer, Use } from '../../core/uses/use.js';
import type { UsesInFile } from '../../parser/found-in.js';
import type { RunNames } from './run-names.js';
import { ownLine } from './own-line.js';
import type { Parse } from './parse-plan.js';
import { hasNoModule, pageCodeNamesFiles } from './read-in-part.js';
import type { Runes } from './runes.js';
import { Undeclared } from './undeclared.js';
import type { Undeclarable } from './undeclared.js';
import { ISSUES, readerFailure, ReadStopped, Unreadable } from './unreadable.js';
import type { UnreadableConfig } from '../../core/doors/readers.js';

type Reach = ReturnType<Runes['buildCsharpReachability']>;
type Scopes = ReturnType<Runes['buildCsharpProjectScopes']>;
type PathToFile = ReturnType<Runes['makeResolvePathToFile']>;

// What Runes tells of the repository that explains uses it could not follow. A person sees them in doctor; any other word of Runes is passed over.
const UNREAD = new Map<string, UnreadableConfig['what']>([['config-unreadable', 'config'], ['module-unknown', 'modules']]);

function targetName(hint: TargetHint | undefined): string {
  if (hint === undefined) return '';
  return hint.kind === 'path' ? hint.specifier : hint.symbolKey;
}

function answerOf(classified: Classification, candidates: readonly TargetHint[]): Answer {
  if (classified.kind === 'resolved') return { kind: 'file', file: classified.resolvedFile };
  const what = targetName(candidates[0]);
  if (classified.kind === 'ambiguous') return { kind: 'ambiguous', what, candidates: [...(classified.candidates ?? [])] };
  switch (classified.reason) {
    case 'outside':
      return { kind: 'outside' };
    case 'unowned':
      return { kind: 'none', what, reason: 'unowned', candidates: classified.resolvedFile === undefined ? [] : [classified.resolvedFile] };
    case 'unfollowed':
      return { kind: 'none', what, reason: 'unfollowed', candidates: [] };
    default:
      return { kind: 'none', what, reason: null, candidates: [] };
  }
}

// An address such as new URL('./folder/', import.meta.url) that names a folder, which is no file and nothing to follow. Runes gives a missing file a reason.
function namesFolder(classified: Classification, [hint]: readonly TargetHint[]): boolean {
  return classified.kind === 'absent' && classified.reason === undefined && hint?.kind === 'path' && hint.callForm === 'new-url';
}

function isUnfollowed({ answer }: Use): boolean {
  return answer.kind === 'none' && answer.reason === 'unfollowed';
}

// Finds the file each use reaches. One for the run, since the resolver keeps what it has read of settings such as tsconfig.json.
export class Resolution {
  readonly unreadable: UnreadableConfig[] = [];
  private reach: Reach | undefined;
  private scopes: Scopes | undefined;
  private resolver: ReturnType<Runes['makeResolver']> | undefined;
  private pathToFile: PathToFile | undefined;
  private readonly undeclared: Undeclared;

  constructor(
    private readonly project: Undeclarable,
    private readonly names: RunNames,
  ) {
    this.undeclared = new Undeclared(project, names);
  }

  usesOf({ path, view }: Parse, { csharp, detected }: UsesInFile): Use[] {
    const lineOf = ownLine(view.content);
    const found = csharp === null ? detected : this.csharpUses(path, csharp);
    this.resolver ??= this.newResolver();
    const { resolver } = this;
    return found.flatMap(({ line, candidates }) => {
      const first = resolver.classifyUse(candidates, path, view.language);
      const outside = first.kind !== 'resolved' && first.kind !== 'ambiguous' && first.reason === 'outside';
      const classified = (outside ? this.undeclared.find(resolver, candidates, path, view.language) : null) ?? first;
      if (namesFolder(classified, candidates)) return [];
      const answer = answerOf(classified, candidates);
      return [{ line: lineOf(line), answer, ...(answer.kind === 'outside' ? { outsideName: targetName(candidates[0]) } : {}) }];
    });
  }

  // Asked once the uses of the file are found, since Runes tells of a project at the first use that needs its modules.
  inPartOf({ path, view }: Parse, uses: Use[]): ReadInPart | null {
    if (view.language === 'html') return pageCodeNamesFiles(view.content) ? 'page-code' : null;
    if (view.language !== 'swift' || !uses.some(isUnfollowed)) return null;
    return hasNoModule(path, this.project.view, this.unreadable) ? 'no-module' : null;
  }

  // Runes keeps what the resolver and the reach of C# have read, and a read that throws part-way leaves the entry it was making half built, so a later file would take its uses from it as if the read had ended; the files after a failed one need new ones.
  forget(): void {
    if (this.reach !== undefined) this.reach = this.newReach();
    this.pathToFile = undefined;
    this.resolver = undefined;
    this.undeclared.letGo();
  }

  // The resolver of Runes keeps the names it was asked for, and a name cut from a text keeps the whole text in memory. What was read of the settings holds no text of a judged file and stays.
  letGo(): void {
    this.resolver = undefined;
    this.undeclared.letGo();
  }

  private newReach(): Reach {
    const { runes, root, view } = this.project;
    return runes.buildCsharpReachability(root, [...this.names.globals.keys()], { files: view });
  }

  private newPathToFile(): PathToFile {
    const { runes, root, ownerOf, view } = this.project;
    return runes.makeResolvePathToFile(root, ownerOf, undefined, {
      files: view,
      onDiagnostic: ({ code, file, line, message }) => {
        const what = UNREAD.get(code);
        if (what !== undefined) this.unreadable.push({ what, file, line: line ?? null, message });
      },
    });
  }

  private newResolver(): ReturnType<Runes['makeResolver']> {
    const { runes, ownerOf } = this.project;
    const resolvePathToFile = (this.pathToFile ??= this.newPathToFile());
    const { symbolTable } = this.names;
    const reach = this.reach === undefined ? {} : { reach: this.reach };
    return runes.makeResolver({ ownerIndex: { ownerOf }, symbolTable, resolvePathToFile, ...reach });
  }

  private csharpScopes(): Scopes {
    const { runes, root, view } = this.project;
    try {
      const facts = [...this.names.globals].map(([path, global]) => ({ path, ...global }));
      const scopes = runes.buildCsharpProjectScopes(root, facts, { files: view });
      this.reach = this.newReach();
      this.resolver = undefined;
      return scopes;
    } catch (error) {
      if (error instanceof Unreadable) throw error;
      const next = `report it at ${ISSUES}; leaving the C# files out of the types whose may_use is in force or whose rules read their uses is the user's decision`;
      throw new ReadStopped(errorItem('parser-failed', `the C# project reader fails: ${firstLine(error)}`, { next }));
    }
  }

  // Before the first C# file, since a use there goes by the global usings of every project.
  prepareCsharp(): void {
    this.scopes ??= this.csharpScopes();
  }

  private csharpUses(path: string, extract: CsharpExtract): DetectedDep[] {
    const scope = this.scopes?.get(path);
    const globals = {
      projectGlobalUsings: scope?.usings ?? [],
      projectGlobalUsingAliases: scope?.aliases ?? [],
      projectGlobalStatics: scope?.statics ?? [],
    };
    try {
      return this.project.runes.assembleCsharpCandidates(extract, globals);
    } catch (error) {
      throw readerFailure('csharp', path, error);
    }
  }
}
