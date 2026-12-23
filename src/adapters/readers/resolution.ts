import { errorItem } from '../../core/report/errors.js';
import type { Classification, FileView, TargetHint } from '@chrisdudek/runes/relations';
import { firstLine } from '../../core/text/lines.js';
import type { Answer, Use } from '../../core/uses/use.js';
import type { Extraction } from './extraction.js';
import { ownLine } from './own-line.js';
import type { Parse } from './parse-plan.js';
import type { Runes } from './runes.js';
import { ISSUES, readerFailure, ReadStopped, Unreadable } from './unreadable.js';
import type { UnreadableConfig } from '../../core/doors/readers.js';

interface Project {
  root: string;
  ownerOf: (path: string) => string | undefined;
  view: FileView;
  runes: Runes;
}

type Reach = ReturnType<Runes['buildCsharpReachability']>;
type Scopes = ReturnType<Runes['buildCsharpProjectScopes']>;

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

export class Resolution {
  readonly unreadable: UnreadableConfig[] = [];
  private reach: Reach | undefined;
  private resolver: ReturnType<Runes['makeResolver']>;

  constructor(
    private readonly project: Project,
    private readonly found: Extraction,
  ) {
    if (found.globals.size > 0) this.resolveCsharp();
    this.resolver = this.newResolver();
  }

  usesOf({ path, view }: Parse): Use[] {
    const lineOf = ownLine(view.content);
    return (this.found.detected.get(path) ?? []).map(({ line, candidates }) => {
      const classified = this.resolver.classifyUse(candidates, path, view.language);
      return { line: lineOf(line), answer: answerOf(classified, candidates) };
    });
  }

  // Runes keeps what the resolver and the reach of C# have read, and a read that throws part-way leaves the entry it was making half built, so a later file would take its uses from it as if the read had ended; the files after a failed one need new ones.
  forget(): void {
    if (this.reach !== undefined) this.reach = this.newReach();
    this.resolver = this.newResolver();
  }

  private newReach(): Reach {
    const { runes, root, view } = this.project;
    return runes.buildCsharpReachability(root, [...this.found.globals.keys()], { files: view });
  }

  private newResolver(): ReturnType<Runes['makeResolver']> {
    const { runes, root, ownerOf, view } = this.project;
    const resolvePathToFile = runes.makeResolvePathToFile(root, ownerOf, undefined, {
      files: view,
      onDiagnostic: ({ code, file, line, message }) => {
        if (code === 'config-unreadable') this.unreadable.push({ file, line: line ?? null, message });
      },
    });
    const { symbolTable } = this.found;
    const reach = this.reach === undefined ? {} : { reach: this.reach };
    return runes.makeResolver({ ownerIndex: { ownerOf }, symbolTable, resolvePathToFile, ...reach });
  }

  private csharpScopes(): Scopes {
    const { runes, root, view } = this.project;
    try {
      const facts = [...this.found.globals].map(([path, global]) => ({ path, ...global }));
      const scopes = runes.buildCsharpProjectScopes(root, facts, { files: view });
      this.reach = this.newReach();
      return scopes;
    } catch (error) {
      if (error instanceof Unreadable) throw error;
      const next = `report it at ${ISSUES}; leaving the C# files out of the types whose may_use is in force or whose rules read their uses is the user's decision`;
      throw new ReadStopped(errorItem('parser-failed', `the C# project reader fails: ${firstLine(error)}`, { next }));
    }
  }

  private resolveCsharp(): void {
    const scopes = this.csharpScopes();
    for (const [path, extract] of this.found.csharp) {
      const scope = scopes.get(path);
      const globals = {
        projectGlobalUsings: scope?.usings ?? [],
        projectGlobalUsingAliases: scope?.aliases ?? [],
        projectGlobalStatics: scope?.statics ?? [],
      };
      try {
        this.found.detected.set(path, this.project.runes.assembleCsharpCandidates(extract, globals));
      } catch (error) {
        throw readerFailure('csharp', path, error);
      }
    }
  }
}
