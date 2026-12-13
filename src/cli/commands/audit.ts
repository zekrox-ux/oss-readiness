import { scanRepository, type AuditRule } from "../../core/scanner.js";
import { repositoryRules } from "../../rules/index.js";
import type { AuditReport } from "../../types/report.js";

export function auditRepositoryCommand(
  repositoryPath: string,
  rules: readonly AuditRule[] = repositoryRules,
): Promise<AuditReport> {
  return scanRepository(repositoryPath, rules);
}
