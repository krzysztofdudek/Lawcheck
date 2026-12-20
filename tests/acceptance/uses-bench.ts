

export const WHY = "  why:  a type's may_use names every type its files may use";

export const REPORT_LINE = 'src/core/report.ts:2  error[forbidden-use]  library may not use command (src/cli/main.ts); it takes may_use [library] from source';

export const TEST81 = ['lawcheck: FAIL  1 error in 1 changed file (against main)', '', REPORT_LINE, WHY, '', 'next: fix src/core/report.ts:2', ''].join('\n');
