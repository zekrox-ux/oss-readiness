import type { AuditReport } from "../../types/report.js";

export function renderTerminalReport(report: AuditReport): string {
  const lines = [`OSS Readiness audit: ${cleanTerminalText(report.repository.root)}`];

  for (const execution of report.rulesExecuted) {
    const label =
      execution.status === "passed"
        ? "PASS"
        : execution.status === "not_applicable"
          ? "N/A"
          : "FAIL";
    lines.push(`${label} ${cleanTerminalText(execution.target)} — ${cleanTerminalText(execution.evidence)}`);
  }

  const applicable = report.rulesExecuted.filter((rule) => rule.status !== "not_applicable");
  const passed = applicable.filter((rule) => rule.status === "passed").length;
  lines.push("");
  lines.push(`${passed}/${applicable.length} checks passed.`);
  lines.push(
    report.score.scorePercent === null
      ? "Readiness score: not scored because no rules were applicable."
      : `Readiness score: ${report.score.scorePercent}/100.`,
  );
  lines.push("Score scope: documentation and repository maintenance signals only; not a security rating.");

  return `${lines.join("\n")}\n`;
}

function cleanTerminalText(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");
}
