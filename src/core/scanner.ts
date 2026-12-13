import { basename } from "node:path";
import { buildRecommendations } from "./recommendations.js";
import { resolveRepositoryRoot } from "./configuration.js";
import { calculateScore } from "./scoring.js";
import { assertValidAuditReport } from "./report-validation.js";
import type {
  AuditReport,
  Finding,
  ReportCategory,
  RuleStatus,
  Severity,
} from "../types/report.js";
import {
  REPORT_CATEGORIES,
  REPORT_SCHEMA_VERSION,
  REPORT_SEVERITIES,
  TOOL_VERSION,
} from "../types/report.js";

export interface ScanContext {
  readonly repositoryRoot: string;
}

export interface RuleEvaluation {
  readonly status: RuleStatus;
  readonly evidence: string;
}

export interface AuditRule {
  readonly id: string;
  readonly category: ReportCategory;
  readonly severity: Severity;
  readonly target: string;
  readonly description: string;
  readonly remediation: string;
  readonly weight: number;
  evaluate(context: ScanContext): Promise<RuleEvaluation>;
}

export interface ScanOptions {
  readonly clock?: () => Date;
  readonly toolVersion?: string;
}

export async function scanRepository(
  requestedPath: string,
  rules: readonly AuditRule[],
  options: ScanOptions = {},
): Promise<AuditReport> {
  const repositoryRoot = await resolveRepositoryRoot(requestedPath);
  validateRules(rules);

  const rulesExecuted = await Promise.all(rules.map((rule) => executeRule(rule, repositoryRoot)));
  const findings = rulesExecuted.flatMap((execution, index) => {
    if (execution.status !== "failed" && execution.status !== "error") {
      return [];
    }
    const rule = rules[index];
    if (!rule) {
      return [];
    }
    const finding: Finding = {
      ruleId: execution.id,
      category: execution.category,
      severity: execution.severity,
      target: execution.target,
      description: execution.description,
      evidence: execution.evidence,
      recommendedRemediation: rule.remediation,
    };
    return [finding];
  });

  const clock = options.clock ?? (() => new Date());
  const report: AuditReport = {
    schemaVersion: REPORT_SCHEMA_VERSION,
    repository: {
      name: basename(repositoryRoot),
      root: repositoryRoot,
    },
    auditedAt: clock().toISOString(),
    tool: {
      name: "OSS Readiness",
      version: options.toolVersion ?? TOOL_VERSION,
    },
    rulesExecuted,
    findings,
    score: calculateScore(rulesExecuted),
    recommendations: buildRecommendations(findings),
  };
  assertValidAuditReport(report);
  return report;
}

async function executeRule(rule: AuditRule, repositoryRoot: string) {
  try {
    const outcome = await rule.evaluate({ repositoryRoot });
    if (!isRuleStatus(outcome.status) || typeof outcome.evidence !== "string") {
      throw new Error("Rule returned an invalid result.");
    }
    return {
      id: rule.id,
      category: rule.category,
      severity: rule.severity,
      target: rule.target,
      status: outcome.status,
      description: rule.description,
      evidence: outcome.evidence,
      weight: rule.weight,
    } as const;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      id: rule.id,
      category: rule.category,
      severity: rule.severity,
      target: rule.target,
      status: "error" as const,
      description: rule.description,
      evidence: `The rule could not complete: ${detail}`,
      weight: rule.weight,
    };
  }
}

function validateRules(rules: readonly AuditRule[]): void {
  const ids = new Set<string>();
  for (const rule of rules) {
    if (!rule || typeof rule !== "object") {
      throw new Error("Audit rules must be objects.");
    }
    if (typeof rule.id !== "string" || !/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(rule.id)) {
      throw new Error(`Invalid rule ID: ${rule.id}`);
    }
    if (ids.has(rule.id)) {
      throw new Error(`Duplicate rule ID: ${rule.id}`);
    }
    if (!Number.isFinite(rule.weight) || rule.weight < 0) {
      throw new Error(`Invalid score weight for rule ${rule.id}`);
    }
    if (!(REPORT_CATEGORIES as readonly string[]).includes(rule.category)) {
      throw new Error(`Invalid category for rule ${rule.id}`);
    }
    if (!(REPORT_SEVERITIES as readonly string[]).includes(rule.severity)) {
      throw new Error(`Invalid severity for rule ${rule.id}`);
    }
    if (
      typeof rule.target !== "string" ||
      !rule.target.trim() ||
      typeof rule.description !== "string" ||
      !rule.description.trim() ||
      typeof rule.remediation !== "string" ||
      !rule.remediation.trim()
    ) {
      throw new Error(`Rule ${rule.id} must include target, description, and remediation text.`);
    }
    if (typeof rule.evaluate !== "function") {
      throw new Error(`Rule ${rule.id} must provide an evaluate function.`);
    }
    ids.add(rule.id);
  }
}

function isRuleStatus(value: unknown): value is RuleStatus {
  return value === "passed" || value === "failed" || value === "error" || value === "not_applicable";
}
