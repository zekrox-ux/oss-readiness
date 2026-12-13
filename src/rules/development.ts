import { inspectRepositoryFile } from "../core/repository-fs.js";
import type { AuditRule, RuleEvaluation, ScanContext } from "../core/scanner.js";

export const developmentRules: readonly AuditRule[] = Object.freeze([
  Object.freeze({
    id: "development.setup-instructions.detected",
    category: "development" as const,
    severity: "medium" as const,
    target: "README.md and CONTRIBUTING.md",
    description: "Setup or installation guidance is detectable in project documentation.",
    remediation: "Document prerequisites, dependency installation, development setup, and the command contributors should run to verify changes.",
    weight: 10,
    async evaluate({ repositoryRoot }: ScanContext): Promise<RuleEvaluation> {
      const documents = ["README.md", "CONTRIBUTING.md"] as const;
      const signals: string[] = [];
      let truncated = false;
      const inspectable: string[] = [];

      for (const document of documents) {
        const result = await inspectRepositoryFile(repositoryRoot, [document]);
        if (result.kind !== "file") {
          continue;
        }
        if (result.content.trim().length > 0) {
          inspectable.push(document);
        }
        truncated ||= result.truncated;
        if (hasSetupSignal(result.content)) {
          signals.push(document);
        }
      }

      if (signals.length > 0) {
        return {
          status: "passed",
          evidence: `Detected setup or installation language in ${signals.join(" and ")}. The instructions were not executed or checked for completeness.`,
        };
      }
      if (inspectable.length === 0) {
        return {
          status: "not_applicable",
          evidence: "No non-empty README or CONTRIBUTING.md content was available; missing and empty files are scored by their required-file rules.",
        };
      }
      if (truncated) {
        return {
          status: "not_applicable",
          evidence: "Documentation exceeded the 1 MiB inspection limit before setup instructions could be confirmed.",
        };
      }
      return {
        status: "failed",
        evidence: `No setup heading and install-command signal were both detected in ${inspectable.join(" and ")}.`,
      };
    },
  }),
]);

function hasSetupSignal(content: string): boolean {
  const setupHeading = /^#{1,6}\s+.*\b(?:getting started|quick ?start|installation|setup|development)\b/im.test(content);
  const installCommand = /\b(?:npm (?:ci|install)|pnpm install|yarn install|pip install|cargo build|go build)\b/i.test(content);
  return setupHeading && installCommand;
}
