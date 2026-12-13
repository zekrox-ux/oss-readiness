import type { AuditReport } from "../../types/report.js";
import { assertValidAuditReport } from "../../core/report-validation.js";

export function renderJsonReport(report: AuditReport): string {
  assertValidAuditReport(report);
  return `${JSON.stringify(report, null, 2)}\n`;
}
