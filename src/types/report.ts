export const REPORT_SCHEMA_VERSION = "1.0.0" as const;
export const TOOL_VERSION = "0.1.0" as const;
export const SCORE_SCOPE = "documentation-and-maintenance-signals-only" as const;

export const REPORT_CATEGORIES = [
  "documentation",
  "community",
  "automation",
  "testing",
  "development",
] as const;

export const REPORT_SEVERITIES = ["critical", "high", "medium", "low", "info"] as const;
export const RULE_STATUSES = ["passed", "failed", "error", "not_applicable"] as const;

export type ReportCategory = (typeof REPORT_CATEGORIES)[number];
export type Severity = (typeof REPORT_SEVERITIES)[number];
export type RuleStatus = (typeof RULE_STATUSES)[number];

export interface RuleExecution {
  readonly id: string;
  readonly category: ReportCategory;
  readonly severity: Severity;
  readonly target: string;
  readonly status: RuleStatus;
  readonly description: string;
  readonly evidence: string;
  readonly weight: number;
}

export interface Finding {
  readonly ruleId: string;
  readonly category: ReportCategory;
  readonly severity: Severity;
  readonly target: string;
  readonly description: string;
  readonly evidence: string;
  readonly recommendedRemediation: string;
}

export interface Recommendation {
  readonly ruleId: string;
  readonly priority: Severity;
  readonly title: string;
  readonly action: string;
}

export interface CategoryScore {
  readonly category: ReportCategory;
  readonly pointsEarned: number;
  readonly pointsAvailable: number;
  readonly scorePercent: number | null;
  readonly passed: number;
  readonly failed: number;
  readonly errored: number;
  readonly notApplicable: number;
}

export interface ScoreBreakdown {
  readonly scope: typeof SCORE_SCOPE;
  readonly scorePercent: number | null;
  readonly pointsEarned: number;
  readonly pointsAvailable: number;
  readonly categories: readonly CategoryScore[];
}

export interface AuditReport {
  readonly schemaVersion: typeof REPORT_SCHEMA_VERSION;
  readonly repository: {
    readonly name: string;
    readonly root: string;
  };
  readonly auditedAt: string;
  readonly tool: {
    readonly name: "OSS Readiness";
    readonly version: string;
  };
  readonly rulesExecuted: readonly RuleExecution[];
  readonly findings: readonly Finding[];
  readonly score: ScoreBreakdown;
  readonly recommendations: readonly Recommendation[];
}
