import type { CategoryScore, ReportCategory, RuleExecution, ScoreBreakdown } from "../types/report.js";
import { SCORE_SCOPE } from "../types/report.js";

/** Each rule contributes its configured weight once; not-applicable rules are excluded. */
export function calculateScore(executions: readonly RuleExecution[]): ScoreBreakdown {
  const categories = new Map<ReportCategory, RuleExecution[]>();
  for (const execution of executions) {
    const categoryRules = categories.get(execution.category) ?? [];
    categoryRules.push(execution);
    categories.set(execution.category, categoryRules);
  }

  const categoryScores = [...categories.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([category, rules]) => calculateCategoryScore(category, rules));
  const pointsEarned = categoryScores.reduce((total, score) => total + score.pointsEarned, 0);
  const pointsAvailable = categoryScores.reduce((total, score) => total + score.pointsAvailable, 0);

  return {
    scope: SCORE_SCOPE,
    scorePercent: percent(pointsEarned, pointsAvailable),
    pointsEarned,
    pointsAvailable,
    categories: categoryScores,
  };
}

function calculateCategoryScore(
  category: ReportCategory,
  rules: readonly RuleExecution[],
): CategoryScore {
  let pointsEarned = 0;
  let pointsAvailable = 0;
  let passed = 0;
  let failed = 0;
  let errored = 0;
  let notApplicable = 0;

  for (const rule of rules) {
    if (rule.status === "not_applicable") {
      notApplicable += 1;
      continue;
    }
    pointsAvailable += rule.weight;
    if (rule.status === "passed") {
      pointsEarned += rule.weight;
      passed += 1;
    } else if (rule.status === "error") {
      errored += 1;
    } else {
      failed += 1;
    }
  }

  return {
    category,
    pointsEarned,
    pointsAvailable,
    scorePercent: percent(pointsEarned, pointsAvailable),
    passed,
    failed,
    errored,
    notApplicable,
  };
}

function percent(earned: number, available: number): number | null {
  return available === 0 ? null : Math.round((earned / available) * 100);
}
