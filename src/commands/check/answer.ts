import { blocking } from '../../core/judgement/next.js';
import { CODES } from '../../core/report/codes.js';
import { fileUnwritable, Stop } from '../../core/report/errors.js';
import type { Report } from '../../core/report/shapes.js';
import { safeJson } from '../../core/text/escapes.js';
import { bytesOfName } from '../../core/text/names.js';
import { renderReport } from '../../output/check.js';
import { sarifLog } from '../../output/sarif.js';
import { renderTap } from '../../output/tap.js';
import { writeGiven } from '../../steps/opening/given-file.js';
import { belowTop, locate } from '../../steps/opening/root.js';
import type { CommandContext, Result } from '../../steps/running/command.js';

// GitHub places a result by its path from the top of the repository, and the report names each file from the folder that holds .lawcheck.
function sarifOf(report: Report, { cwd, tools, version }: CommandContext): string {
  const { hide } = tools;
  const prefix = Buffer.from(belowTop(tools.git, locate(tools, cwd)), 'utf8');
  const all = [...report.findings, ...report.debt, ...(report.notRead?.findings ?? [])];
  const findings = all.map((finding) => ({ ...finding, message: hide(finding.message), why: hide(finding.why) }));
  const pathBytes = (file: string) => Buffer.concat([prefix, bytesOfName(hide(file))]);
  return safeJson(sarifLog(findings, CODES, { version: version(), pathBytes }));
}

export function printedReport(report: Report, sarif: string | null, context: CommandContext): Result {
  const { cwd, json, tools: { disk, record, hide } } = context;
  // A file with no finding of a crashed rule would tell code scanning that its open alerts were fixed.
  if (sarif !== null && report.crashes === undefined) {
    record.step('writing the SARIF file');
    const cause = writeGiven(disk, cwd, sarif, sarifOf(report, context));
    if (cause !== null) {
      throw new Stop([fileUnwritable(sarif, { cause })], report.reviews?.calls_made ?? 0);
    }
  }
  record.step('writing the report');
  const stdout = report.results === undefined ? renderReport(report, { json, hide }) : renderTap(report, report.results, hide);
  if (report.crashes !== undefined) return { code: 2, stdout };
  return { code: blocking(report).length > 0 ? 1 : 0, stdout };
}
