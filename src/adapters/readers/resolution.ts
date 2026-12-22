import { errorItem } from '../../core/report/errors.js';
import type { Classification, FileView, TargetHint } from '@chrisdudek/runes/relations';
import { firstLine } from '../../core/text/lines.js';
import type { Answer, Use } from '../../core/uses/use.js';
import type { Extraction } from './extraction.js';
import type { RunNames } from './run-names.js';
import { ownLine } from './own-line.js';
import type { Parse } from './parse-plan.js';
import type { Runes } from './runes.js';
import { readerFailure, ReadStopped, Unreadable } from './unreadable.js';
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

// Finds the file each use reaches. One for the run, since the resolver keeps what it has read of settings such as tsconfig.json.
export class Resolution {
  readonly unreadable: UnreadableConfig[] = [];
  private reach: Reach | undefined;
  private scopes: Scopes | undefined;
  private resolver: ReturnType<Runes['makeResolver']> | undefined;

  constructor(
    private readonly project: Project,
    private readonly names: RunNames,
  ) {}

  usesOf({ path, view }: Parse, found: Extraction): Use[] {
    const lineOf = ownLine(view.content);
    this.resolver ??= this.newResolver();
    const { resolver } = this;
    return (found.detected.get(path) ?? []).map(({ line, candidates }) => {
      const classified = resolver.classifyUse(candidates, path, view.language);
      return { line: lineOf(line), answer: answerOf(classified, candidates) };
    });
  }

  // Runes keeps what the resolver and the reach of C# have read, and a read that throws part-way leaves the entry it was making half built, so a later file would take its uses from it as if the read had ended; the files after a failed one need new ones.
  forget(): void {
    if (this.reach !== undefined) this.reach = this.newReach();
    this.resolver = undefined;
  }

  private newReach(): Reach {
    const { runes, root, view } = this.project;
    return runes.buildCsharpReachability(root, [...this.names.globals.keys()], { files: view });
  }

  private newResolver(): ReturnType<Runes['makeResolver']> {
    const { runes, root, ownerOf, view } = this.project;
    const resolvePathToFile = runes.makeResolvePathToFile(root, ownerOf, undefined, {
      files: view,
      onDiagnostic: ({ code, file, line, message }) => {
        if (code === 'config-unreadable') this.unreadable.push({ file, line: line ?? null, message });
      },
    });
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
      const next = 'report the failure of the C# project reader; until it is fixed, no C# use can be judged';
      throw new ReadStopped(errorItem('parser-failed', `the C# project reader fails: ${firstLine(error)}`, { next }));
    }
  }

  resolveCsharp({ csharp, detected }: Extraction): void {
    this.scopes ??= this.csharpScopes();
    for (const [path, extract] of csharp) {
      const scope = this.scopes.get(path);
      const globals = {
        projectGlobalUsings: scope?.usings ?? [],
        projectGlobalUsingAliases: scope?.aliases ?? [],
        projectGlobalStatics: scope?.statics ?? [],
      };
      try {
        detected.set(path, this.project.runes.assembleCsharpCandidates(extract, globals));
      } catch (error) {
        throw readerFailure('csharp', path, error);
      }
    }
  }
}
