import type { Finding, Recommendation } from "../types/report.js";

export function buildRecommendations(findings: readonly Finding[]): Recommendation[] {
  return findings.map((finding) => ({
    ruleId: finding.ruleId,
    priority: finding.severity,
    title: finding.description,
    action: finding.recommendedRemediation,
  }));
}
