import { calculateScore } from "./scoring.js";
import {
  REPORT_CATEGORIES,
  REPORT_SEVERITIES,
  REPORT_SCHEMA_VERSION,
  RULE_STATUSES,
  SCORE_SCOPE,
  type AuditReport,
  type Finding,
  type Recommendation,
  type RuleExecution,
  type Severity,
} from "../types/report.js";

/** Return all detected problems without trusting input from an external JSON report. */
export function getAuditReportValidationErrors(value: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(value)) {
    return ["report must be an object"];
  }
  checkKeys(
    value,
    ["schemaVersion", "repository", "auditedAt", "tool", "rulesExecuted", "findings", "score", "recommendations"],
    "report",
    errors,
  );

  if (value.schemaVersion !== REPORT_SCHEMA_VERSION) errors.push("schemaVersion is unsupported");
  if (!isRecord(value.repository)) {
    errors.push("repository must be an object");
  } else {
    checkKeys(value.repository, ["name", "root"], "repository", errors);
    requireText(value.repository.name, "repository.name", errors);
    requireText(value.repository.root, "repository.root", errors);
  }
  if (typeof value.auditedAt !== "string" || !isCanonicalTimestamp(value.auditedAt)) {
    errors.push("auditedAt must be a canonical ISO timestamp");
  }
  if (!isRecord(value.tool)) {
    errors.push("tool must be an object");
  } else {
    checkKeys(value.tool, ["name", "version"], "tool", errors);
    if (value.tool.name !== "OSS Readiness") errors.push("tool.name is unsupported");
    requireText(value.tool.version, "tool.version", errors);
  }

  const ruleIds = new Set<string>();
  const validExecutions: RuleExecution[] = [];
  if (!Array.isArray(value.rulesExecuted)) {
    errors.push("rulesExecuted must be an array");
  } else {
    value.rulesExecuted.forEach((execution, index) => {
      if (!isRuleExecution(execution, `rulesExecuted[${index}]`, errors)) return;
      if (ruleIds.has(execution.id)) errors.push(`rulesExecuted contains duplicate rule ID ${execution.id}`);
      ruleIds.add(execution.id);
      validExecutions.push(execution);
    });
  }

  const findingsById = new Map<string, Finding>();
  if (!Array.isArray(value.findings)) {
    errors.push("findings must be an array");
  } else {
    value.findings.forEach((finding, index) => {
      if (!isFinding(finding, `findings[${index}]`, errors)) return;
      if (findingsById.has(finding.ruleId)) errors.push(`findings contains duplicate rule ID ${finding.ruleId}`);
      findingsById.set(finding.ruleId, finding);
      const execution = validExecutions.find((candidate) => candidate.id === finding.ruleId);
      if (!execution || (execution.status !== "failed" && execution.status !== "error")) {
        errors.push(`finding ${finding.ruleId} does not refer to a failed or errored rule`);
      } else if (
        finding.category !== execution.category ||
        finding.severity !== execution.severity ||
        finding.target !== execution.target ||
        finding.description !== execution.description ||
        finding.evidence !== execution.evidence
      ) {
        errors.push(`finding ${finding.ruleId} does not match its rule execution`);
      }
    });
  }

  for (const execution of validExecutions) {
    const shouldHaveFinding = execution.status === "failed" || execution.status === "error";
    if (shouldHaveFinding !== findingsById.has(execution.id)) {
      errors.push(`finding presence does not match status for rule ${execution.id}`);
    }
  }

  const validFindings = [...findingsById.values()];
  if (!Array.isArray(value.recommendations)) {
    errors.push("recommendations must be an array");
  } else {
    const recommendations = new Map<string, Recommendation>();
    value.recommendations.forEach((recommendation, index) => {
      if (!isRecommendation(recommendation, `recommendations[${index}]`, errors)) return;
      if (recommendations.has(recommendation.ruleId)) {
        errors.push(`recommendations contains duplicate rule ID ${recommendation.ruleId}`);
      }
      recommendations.set(recommendation.ruleId, recommendation);
      const finding = findingsById.get(recommendation.ruleId);
      if (
        !finding ||
        recommendation.priority !== finding.severity ||
        recommendation.title !== finding.description ||
        recommendation.action !== finding.recommendedRemediation
      ) {
        errors.push(`recommendation ${recommendation.ruleId} does not match its finding`);
      }
    });
    if (recommendations.size !== validFindings.length) {
      errors.push("recommendations must contain exactly one entry for each finding");
    }
  }

  if (validExecutions.length === (Array.isArray(value.rulesExecuted) ? value.rulesExecuted.length : -1)) {
    validateScore(value.score, validExecutions, errors);
  } else if (!isRecord(value.score)) {
    errors.push("score must be an object");
  }

  return errors;
}

export function assertValidAuditReport(value: unknown): asserts value is AuditReport {
  const errors = getAuditReportValidationErrors(value);
  if (errors.length > 0) {
    throw new TypeError(`Invalid OSS Readiness report: ${errors.join("; ")}`);
  }
}

function isRuleExecution(value: unknown, path: string, errors: string[]): value is RuleExecution {
  if (!isRecord(value)) {
    errors.push(`${path} must be an object`);
    return false;
  }
  checkKeys(
    value,
    ["id", "category", "severity", "target", "status", "description", "evidence", "weight"],
    path,
    errors,
  );
  const valid =
    isRuleId(value.id) &&
    isCategory(value.category) &&
    isSeverity(value.severity) &&
    isNonEmptyText(value.target) &&
    isStatus(value.status) &&
    isNonEmptyText(value.description) &&
    isNonEmptyText(value.evidence) &&
    typeof value.weight === "number" &&
    Number.isFinite(value.weight) &&
    value.weight >= 0;
  if (!valid) errors.push(`${path} has invalid rule fields`);
  return valid;
}

function isFinding(value: unknown, path: string, errors: string[]): value is Finding {
  if (!isRecord(value)) {
    errors.push(`${path} must be an object`);
    return false;
  }
  checkKeys(
    value,
    ["ruleId", "category", "severity", "target", "description", "evidence", "recommendedRemediation"],
    path,
    errors,
  );
  const valid =
    isRuleId(value.ruleId) &&
    isCategory(value.category) &&
    isSeverity(value.severity) &&
    isNonEmptyText(value.target) &&
    isNonEmptyText(value.description) &&
    isNonEmptyText(value.evidence) &&
    isNonEmptyText(value.recommendedRemediation);
  if (!valid) errors.push(`${path} has invalid finding fields`);
  return valid;
}

function isRecommendation(value: unknown, path: string, errors: string[]): value is Recommendation {
  if (!isRecord(value)) {
    errors.push(`${path} must be an object`);
    return false;
  }
  checkKeys(value, ["ruleId", "priority", "title", "action"], path, errors);
  const valid =
    isRuleId(value.ruleId) &&
    isSeverity(value.priority) &&
    isNonEmptyText(value.title) &&
    isNonEmptyText(value.action);
  if (!valid) errors.push(`${path} has invalid recommendation fields`);
  return valid;
}

function validateScore(value: unknown, rules: readonly RuleExecution[], errors: string[]): void {
  if (!isRecord(value)) {
    errors.push("score must be an object");
    return;
  }
  checkKeys(value, ["scope", "scorePercent", "pointsEarned", "pointsAvailable", "categories"], "score", errors);
  const expected = calculateScore(rules);
  if (
    value.scope !== SCORE_SCOPE ||
    value.scorePercent !== expected.scorePercent ||
    value.pointsEarned !== expected.pointsEarned ||
    value.pointsAvailable !== expected.pointsAvailable ||
    !Array.isArray(value.categories) ||
    value.categories.length !== expected.categories.length
  ) {
    errors.push("score breakdown does not match the executed rules");
    return;
  }
  const actualCategories = new Map<string, Record<string, unknown>>();
  for (const [index, actual] of value.categories.entries()) {
    if (!isRecord(actual)) {
      errors.push(`score.categories[${index}] must be an object`);
      continue;
    }
    checkKeys(
      actual,
      ["category", "pointsEarned", "pointsAvailable", "scorePercent", "passed", "failed", "errored", "notApplicable"],
      `score.categories[${index}]`,
      errors,
    );
    if (typeof actual.category !== "string" || actualCategories.has(actual.category)) {
      errors.push(`score.categories[${index}] has an invalid or duplicate category`);
      continue;
    }
    actualCategories.set(actual.category, actual);
  }
  for (const category of expected.categories) {
    const actual = actualCategories.get(category.category);
    if (!actual) {
      errors.push(`score is missing category ${category.category}`);
      continue;
    }
    if (
      actual.category !== category.category ||
      actual.pointsEarned !== category.pointsEarned ||
      actual.pointsAvailable !== category.pointsAvailable ||
      actual.scorePercent !== category.scorePercent ||
      actual.passed !== category.passed ||
      actual.failed !== category.failed ||
      actual.errored !== category.errored ||
      actual.notApplicable !== category.notApplicable
    ) {
      errors.push(`score category ${category.category} does not match the executed rules`);
    }
  }
}

function requireText(value: unknown, path: string, errors: string[]): void {
  if (!isNonEmptyText(value)) errors.push(`${path} must be a non-empty string`);
}

function checkKeys(
  value: Record<string, unknown>,
  expectedKeys: readonly string[],
  path: string,
  errors: string[],
): void {
  const expected = new Set(expectedKeys);
  for (const key of Object.keys(value)) {
    if (!expected.has(key)) errors.push(`${path} contains unknown field ${key}`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isRuleId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(value);
}

function isCategory(value: unknown): value is (typeof REPORT_CATEGORIES)[number] {
  return typeof value === "string" && (REPORT_CATEGORIES as readonly string[]).includes(value);
}

function isSeverity(value: unknown): value is Severity {
  return typeof value === "string" && (REPORT_SEVERITIES as readonly string[]).includes(value);
}

function isStatus(value: unknown): value is (typeof RULE_STATUSES)[number] {
  return typeof value === "string" && (RULE_STATUSES as readonly string[]).includes(value);
}

function isCanonicalTimestamp(value: string): boolean {
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}
