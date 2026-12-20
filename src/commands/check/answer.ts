import { blocking } from '../../core/judgement/next.js';
import { CODES } from '../../core/report/codes.js';
import { Stop } from '../../core/report/errors.js';
import type { Report } from '../../core/report/shapes.js';
import { safeJson } from '../../core/text/escapes.js';
import { bytesOfName } from '../../core/text/names.js';
import { renderReport } from '../../output/check.js';
import { sarifLog } from '../../output/sarif.js';
import { writeGiven } from '../../steps/opening/given-file.js';
import { belowTop, locate } from '../../steps/opening/root.js';
import type { CommandContext, Result } from '../../steps/running/command.js';

// GitHub places a result by its path from the top of the repository, and the report names each file from the folder that holds .lawcheck.
function sarifOf(report: Report, { cwd, tools: { git, hide }, version }: CommandContext): string {
  const prefix = Buffer.from(belowTop(git, locate(git, cwd)), 'utf8');
  const all = [...report.findings, ...report.debt];
  const findings = all.map((finding) => ({ ...finding, message: hide(finding.message), why: hide(finding.why) }));
  const pathBytes = (file: string) => Buffer.concat([prefix, bytesOfName(hide(file))]);
  return safeJson(sarifLog(findings, CODES, { version: version(), pathBytes }));
}

// sarif is the file the findings also go to as SARIF, or null.
export function printedReport(report: Report, sarif: string | null, context: CommandContext): Result {
  const { cwd, json, tools: { record, hide } } = context;
  if (sarif !== null) {
    record.step('writing the SARIF file');
    const cause = writeGiven(cwd, sarif, sarifOf(report, context));
    if (cause !== null) {
      throw new Stop([{ code: 'file-unwritable', file: sarif, line: null, message: `cannot be written (${cause})` }], report.reviews?.calls_made ?? 0);
    }
  }
  record.step('writing the report');
  return { code: blocking(report).length > 0 ? 1 : 0, stdout: renderReport(report, { json, hide }) };
}
