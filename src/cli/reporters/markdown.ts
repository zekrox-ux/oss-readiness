import type { AuditReport } from "../../types/report.js";
import { assertValidAuditReport } from "../../core/report-validation.js";

export function renderMarkdownReport(report: AuditReport): string {
  assertValidAuditReport(report);
  const score = report.score.scorePercent === null ? "Not scored" : `${report.score.scorePercent}/100`;
  const calculation =
    report.score.pointsAvailable === 0
      ? "Calculation: not scored because no rules were applicable."
      : "Calculation: round(100 × points earned ÷ points available).";
  const lines = [
    `# OSS Readiness report: ${escapeMarkdown(report.repository.name)}`,
    "",
    `- **Schema:** ${report.schemaVersion}`,
    `- **Audited:** ${escapeMarkdown(report.auditedAt)}`,
    `- **Tool:** ${escapeMarkdown(report.tool.name)} ${escapeMarkdown(report.tool.version)}`,
    `- **Score:** ${score}`,
    "- **Scope:** Documentation and repository maintenance signals only; not a security rating.",
    `- **Repository:** ${escapeMarkdown(report.repository.root)}`,
    "",
    "## Score breakdown",
    "",
    `Overall: ${report.score.pointsEarned}/${report.score.pointsAvailable} weighted points.`,
    "",
    calculation,
    "",
    "| Category | Earned | Available | Score | Passed | Failed | Errors | N/A |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];

  for (const category of report.score.categories) {
    const categoryScore =
      category.scorePercent === null ? "Not scored" : `${category.scorePercent}/100`;
    lines.push(
      `| ${escapeMarkdown(category.category)} | ${category.pointsEarned} | ${category.pointsAvailable} | ${categoryScore} | ${category.passed} | ${category.failed} | ${category.errored} | ${category.notApplicable} |`,
    );
  }

  lines.push(
    "",
    "## Checks",
    "",
    "| Rule ID | Category | Result | Weight | Evidence |",
    "| --- | --- | --- | ---: | --- |",
  );

  for (const execution of report.rulesExecuted) {
    lines.push(
      `| \`${execution.id}\` | ${escapeMarkdown(execution.category)} | ${escapeMarkdown(execution.status)} | ${execution.weight} | ${escapeMarkdown(execution.evidence)} |`,
    );
  }

  lines.push(
    "",
    "## Findings",
    "",
  );

  if (report.findings.length === 0) {
    lines.push("No failing findings were produced.");
  } else {
    for (const finding of report.findings) {
      lines.push(
        `### ${escapeMarkdown(finding.description)}`,
        "",
        `- **Rule:** \`${finding.ruleId}\``,
        `- **Category:** ${escapeMarkdown(finding.category)}`,
        `- **Severity:** ${escapeMarkdown(finding.severity)}`,
        `- **Target:** \`${escapeCode(finding.target)}\``,
        `- **Evidence:** ${escapeMarkdown(finding.evidence)}`,
        `- **Remediation:** ${escapeMarkdown(finding.recommendedRemediation)}`,
        "",
      );
    }
  }

  lines.push("## Recommendations", "");
  if (report.recommendations.length === 0) {
    lines.push("No recommendations.");
  } else {
    for (const recommendation of report.recommendations) {
      lines.push(`- **${escapeMarkdown(recommendation.priority)}:** ${escapeMarkdown(recommendation.action)}`);
    }
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

function escapeMarkdown(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\\`*_{}\[\]()#+!|>~]/g, "\\$&")
    .replace(/[\r\n]+/g, " ");
}

function escapeCode(value: string): string {
  return value.replace(/[\\`]/g, "\\$&").replace(/[\r\n]+/g, " ");
}
