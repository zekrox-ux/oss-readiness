export { buildRecommendations } from "./core/recommendations.js";
export { scanRepository } from "./core/scanner.js";
export type { AuditRule, RuleEvaluation, ScanContext, ScanOptions } from "./core/scanner.js";
export { calculateScore } from "./core/scoring.js";
export { repositoryRules } from "./rules/index.js";
export {
  REPORT_CATEGORIES,
  REPORT_SCHEMA_VERSION,
  REPORT_SEVERITIES,
  RULE_STATUSES,
  SCORE_SCOPE,
  TOOL_VERSION,
} from "./types/report.js";
export type {
  AuditReport,
  CategoryScore,
  Finding,
  Recommendation,
  ReportCategory,
  RuleExecution,
  RuleStatus,
  ScoreBreakdown,
  Severity,
} from "./types/report.js";
