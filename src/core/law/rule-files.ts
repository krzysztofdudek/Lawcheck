import { readError } from '../report/errors.js';
import { LAW, RULES_DIR, RULES_LIB } from '../report/paths.js';
import type { ErrorItem } from '../report/shapes.js';
import { decode, isBinary } from '../text/lines.js';
import type { ContextItem, Law, Rule } from './law.js';
import type { Read } from './typing.js';

export interface RuleText {
  path: string;
  text: string;
}

export interface ReviewerRule {
  text: string;
  context: RuleText[];
  companion: RuleText | null;
}

export interface Kinds {
  errors: ErrorItem[];
  unreadable: ErrorItem[];
  scripts: Set<string>;
  reviewers: Map<string, ReviewerRule>;
}

class KindsReader {
  readonly kinds: Kinds = { errors: [], unreadable: [], scripts: new Set(), reviewers: new Map() };
  private readonly present: Set<string>;
  private readonly expected = new Set<string>();

  constructor(
    private readonly files: string[],
    private readonly read: Read,
    private readonly isLink: (path: string) => boolean,
  ) {
    this.present = new Set(files);
  }

  rule(rule: Rule): void {
    const script = `${RULES_DIR}${rule.id}.mjs`;
    const prose = `${RULES_DIR}${rule.id}.md`;
    this.expected.add(script);
    this.expected.add(prose);
    const hasScript = this.present.has(script);
    const hasProse = this.present.has(prose);
    if (!hasScript && !hasProse) this.missing(rule, script, prose);
    else if (hasScript && hasProse) {
      this.kinds.errors.push({
        code: 'rule-file-without-entry',
        file: prose,
        line: null,
        message: `the rule '${rule.id}' already has its script ${script}`,
        next: `keep one of ${script} and ${prose}, then run lawcheck check`,
      });
    } else if (hasScript) this.script(rule);
    else this.reviewer(rule, prose);
  }

  strays(): void {
    for (const file of this.files) {
      if (!file.startsWith(RULES_DIR) || file.startsWith(RULES_LIB) || this.expected.has(file)) continue;
      this.kinds.errors.push({ code: 'rule-file-without-entry', file, line: null, message: 'the file is no rule of the law and lies outside .lawcheck/rules/lib/' });
    }
  }

  private invalid(line: number, message: string): void {
    this.kinds.errors.push({ code: 'law-invalid', file: LAW, line, message });
  }

  private missing(rule: Rule, script: string, prose: string): void {
    const { errors } = this.kinds;
    const link = [script, prose].find(this.isLink);
    if (link === undefined) errors.push({ code: 'rule-missing-file', file: LAW, line: rule.line, message: `the rule '${rule.id}' has neither ${script} nor ${prose}` });
    else {
      errors.push({
        code: 'rule-missing-file',
        file: LAW,
        line: rule.line,
        message: `the rule '${rule.id}' has neither ${script} nor ${prose} as a file: ${link} is a symbolic link, and Lawcheck reads no rule through one`,
        next: `ask the user to replace the symbolic link ${link} with the rule file itself, then run lawcheck check`,
      });
    }
  }

  private script(rule: Rule): void {
    this.kinds.scripts.add(rule.id);
    if (rule.context !== null) this.invalid(rule.contextLine!, `the script rule '${rule.id}' takes no 'context'; only a reviewer rule does`);
    if (rule.companion !== null) this.invalid(rule.companion.line, `the script rule '${rule.id}' takes no 'companion'; only a reviewer rule does`);
  }

  private reviewer(rule: Rule, prose: string): void {
    const text = this.textOf(prose, () => this.invalid(rule.line, `the file ${prose} of the rule '${rule.id}' is binary`));
    if (text !== null && text.trim() === '') {
      this.kinds.errors.push({ code: 'rule-missing-file', file: LAW, line: rule.line, message: `the file ${prose} of the rule '${rule.id}' holds only whitespace` });
    }
    const context = (rule.context ?? []).flatMap((item) => this.contextOf(rule, item) ?? []);
    const companion = rule.companion === null ? null : this.companionOf(rule, rule.companion);
    if (text !== null) this.kinds.reviewers.set(rule.id, { text, context, companion });
  }

  private textOf(path: string, binary: () => void): string | null {
    try {
      const bytes = this.read(path);
      if (!isBinary(bytes)) return decode(bytes);
      binary();
    } catch (error) {
      this.kinds.errors.push(readError(path, error));
    }
    return null;
  }

  private contextOf(rule: Rule, { path, line }: ContextItem): RuleText | null {
    const named = `'context' of rule '${rule.id}' names '${path}'`;
    if (!this.present.has(path)) {
      this.invalid(line, `${named}, which is no file git lists here`);
      return null;
    }
    const { unreadable } = this.kinds;
    let bytes: Uint8Array;
    try {
      bytes = this.read(path);
    } catch (error) {
      if (!unreadable.some((known) => known.file === path)) unreadable.push(readError(path, error));
      return null;
    }
    if (!isBinary(bytes)) return { path, text: decode(bytes) };
    this.invalid(line, `${named}, which is binary`);
    return null;
  }

  private companionOf(rule: Rule, { path, line }: ContextItem): RuleText | null {
    const named = `'companion' of rule '${rule.id}' names '${path}'`;
    if (!path.startsWith(RULES_LIB) || !path.endsWith('.mjs')) this.invalid(line, `${named}, which is no .mjs file in ${RULES_LIB}`);
    else if (!this.present.has(path)) this.invalid(line, `${named}, which is no file git lists here`);
    else {
      const text = this.textOf(path, () => this.invalid(line, `${named}, which is binary`));
      if (text !== null) return { path, text };
    }
    return null;
  }
}

export function ruleKinds(law: Law, files: string[], read: Read, isLink: (path: string) => boolean = () => false): Kinds {
  const reader = new KindsReader(files, read, isLink);
  for (const rule of law.rules.values()) reader.rule(rule);
  reader.strays();
  return reader.kinds;
}

export function ruleKind(kinds: Kinds, id: string): 'script' | 'reviewer' {
  return kinds.scripts.has(id) ? 'script' : 'reviewer';
}
