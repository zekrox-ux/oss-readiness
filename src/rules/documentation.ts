import { inspectRepositoryFile } from "../core/repository-fs.js";
import type { AuditRule, RuleEvaluation, ScanContext } from "../core/scanner.js";

const requiredDocuments = [
  {
    id: "docs.readme.present",
    file: "README.md",
    description: "A non-empty README is available at the repository root.",
    remediation: "Add a README.md with a project overview and basic usage guidance.",
  },
  {
    id: "docs.license.present",
    file: "LICENSE",
    description: "A non-empty LICENSE file is available at the repository root.",
    remediation: "Choose an appropriate license and add its full text in a root-level LICENSE file.",
  },
  {
    id: "docs.contributing.present",
    file: "CONTRIBUTING.md",
    description: "Contributor guidance is available at the repository root.",
    remediation: "Add CONTRIBUTING.md with development setup, validation commands, and contribution steps.",
  },
  {
    id: "docs.code-of-conduct.present",
    file: "CODE_OF_CONDUCT.md",
    description: "A community code of conduct is available at the repository root.",
    remediation: "Adopt a recognized code of conduct and document how people can report concerns.",
  },
  {
    id: "docs.security.present",
    file: "SECURITY.md",
    description: "Security reporting guidance is available at the repository root.",
    remediation: "Add SECURITY.md with supported versions and a private vulnerability reporting route.",
  },
] as const;

export const documentationRules: readonly AuditRule[] = Object.freeze(
  requiredDocuments.map((document) =>
    Object.freeze({
      id: document.id,
      category: "documentation" as const,
      severity: "medium" as const,
      target: document.file,
      description: document.description,
      remediation: document.remediation,
      weight: 10,
      async evaluate({ repositoryRoot }: ScanContext): Promise<RuleEvaluation> {
        const inspection = await inspectRepositoryFile(repositoryRoot, [document.file]);
        if (inspection.kind === "file") {
          if (inspection.content.trim().length > 0) {
            return {
              status: "passed",
              evidence: `${document.file} exists and is not empty${inspection.truncated ? " (the content check was limited to the first 1 MiB)" : ""}.`,
            };
          }
          return {
            status: inspection.truncated ? "error" : "failed",
            evidence: inspection.truncated
              ? `${document.file} exceeds the inspection limit and contained no non-whitespace text in the inspected portion.`
              : `${document.file} is empty or contains only whitespace.`,
          };
        }

        if (inspection.kind === "unreadable" || inspection.kind === "changed") {
          return {
            status: "error",
            evidence:
              inspection.kind === "changed"
                ? `${document.file} changed while being checked.`
                : `${document.file} could not be read: ${inspection.evidence}`,
          };
        }
        const evidence =
          inspection.kind === "missing"
            ? `${document.file} is missing.`
            : inspection.kind === "symbolic_link"
              ? `${document.file} must not be a symbolic link.`
              : inspection.kind === "invalid_path"
                ? `${document.file} is not a safe path.`
                : `${document.file} is not a regular file.`;
        return { status: "failed", evidence };
      },
    }),
  ),
);

export const readmeStructureRule: AuditRule = Object.freeze({
  id: "docs.readme.structure",
  category: "documentation",
  severity: "low",
  target: "README.md",
  description: "The README has basic structural signals for an overview and navigable guidance.",
  remediation: "Include a project title, a short overview, and at least one section that helps readers get started or use the project.",
  weight: 5,
  async evaluate({ repositoryRoot }: ScanContext): Promise<RuleEvaluation> {
    const inspection = await inspectRepositoryFile(repositoryRoot, ["README.md"]);
    if (inspection.kind !== "file" || inspection.content.trim().length === 0) {
      return {
        status: "not_applicable",
        evidence: "README presence or content is handled by the separate required-file rule.",
      };
    }

    const headings = [...inspection.content.matchAll(/^#{1,6}\s+\S.*$/gm)].map(([heading]) => heading);
    const hasTitle = /^#\s+\S/m.test(inspection.content);
    const hasSection = /^#{2,6}\s+\S/m.test(inspection.content);
    const hasBodyText = inspection.content
      .split(/\r?\n/u)
      .some((line) => line.trim().length > 0 && !/^\s*#{1,6}\s/u.test(line));

    if (hasTitle && hasSection && hasBodyText) {
      return {
        status: "passed",
        evidence: `Detected a top-level title, ${headings.length - 1} section heading(s), and non-heading text. This is a structural heuristic, not a content-quality review.`,
      };
    }
    if (inspection.truncated) {
      return {
        status: "not_applicable",
        evidence: "The README exceeds the 1 MiB inspection limit; its full structure was not evaluated.",
      };
    }
    return {
      status: "failed",
      evidence: `Detected title: ${hasTitle}; section heading: ${hasSection}; non-heading text: ${hasBodyText}.`,
    };
  },
});
