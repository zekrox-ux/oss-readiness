import {
  inspectRepositoryFile,
  listRepositoryDirectory,
  type RepositoryFileInspection,
} from "../core/repository-fs.js";
import type { AuditRule, RuleEvaluation, ScanContext } from "../core/scanner.js";

const issueTemplateDirectories = [
  [".github", "ISSUE_TEMPLATE"],
  ["docs", "ISSUE_TEMPLATE"],
  ["ISSUE_TEMPLATE"],
] as const;

const pullRequestTemplateDirectories = [
  [".github", "PULL_REQUEST_TEMPLATE"],
  ["docs", "PULL_REQUEST_TEMPLATE"],
  ["PULL_REQUEST_TEMPLATE"],
] as const;

export const communityRules: readonly AuditRule[] = Object.freeze([
  Object.freeze({
    id: "community.issue-templates.present",
    category: "community" as const,
    severity: "low" as const,
    target: ".github/ISSUE_TEMPLATE/",
    description: "A non-empty issue template file is present in a recognized GitHub location.",
    remediation: "Add a non-empty Markdown issue template or YAML issue form in an ISSUE_TEMPLATE directory.",
    weight: 5,
    async evaluate({ repositoryRoot }: ScanContext): Promise<RuleEvaluation> {
      return detectTemplates(repositoryRoot, issueTemplateDirectories, [".md", ".yml"]);
    },
  }),
  Object.freeze({
    id: "community.pull-request-template.present",
    category: "community" as const,
    severity: "low" as const,
    target: "PULL_REQUEST_TEMPLATE",
    description: "At least one non-empty GitHub pull request template is available.",
    remediation: "Add a pull_request_template.md file or a template file in a PULL_REQUEST_TEMPLATE directory.",
    weight: 5,
    async evaluate({ repositoryRoot }: ScanContext): Promise<RuleEvaluation> {
      return detectTemplates(
        repositoryRoot,
        pullRequestTemplateDirectories,
        [".md", ".txt"],
        ["pull_request_template.md", "pull_request_template.txt"],
      );
    },
  }),
]);

async function detectTemplates(
  repositoryRoot: string,
  directoryCandidates: readonly (readonly string[])[],
  extensions: readonly string[],
  directFileNames: readonly string[] = [],
): Promise<RuleEvaluation> {
  const found: string[] = [];
  const unsafe: string[] = [];

  for (const candidate of directFileNames) {
    for (const parent of [[], ["docs"], [".github"]] as const) {
      const segments = [...parent, candidate];
      const inspection = await inspectRepositoryFile(repositoryRoot, segments);
      recordInspection(inspection, segments.join("/"), found, unsafe);
    }
  }

  for (const directorySegments of directoryCandidates) {
    const directory = await listRepositoryDirectory(repositoryRoot, directorySegments);
    if (directory.kind !== "directory") {
      if (directory.kind !== "missing") {
        unsafe.push(directory.evidence);
      }
      continue;
    }

    for (const entry of directory.entries) {
      const extension = entry.slice(entry.lastIndexOf(".")).toLowerCase();
      if (!extensions.includes(extension) || entry.toLowerCase() === "config.yml") {
        continue;
      }
      const segments = [...directorySegments, entry];
      const inspection = await inspectRepositoryFile(repositoryRoot, segments);
      recordInspection(inspection, segments.join("/"), found, unsafe);
    }
  }

  if (found.length > 0) {
    return {
      status: "passed",
      evidence: `Found non-empty template file(s): ${found.join(", ")}. Template contents and GitHub validity were not checked.`,
    };
  }
  if (unsafe.length > 0) {
    return {
      status: "error",
      evidence: `No templates could be confirmed safely. ${unsafe[0]}`,
    };
  }
  return {
    status: "failed",
    evidence: "No non-empty issue or pull request template was found in the checked GitHub locations.",
  };
}

function recordInspection(
  inspection: RepositoryFileInspection,
  relativePath: string,
  found: string[],
  unsafe: string[],
): void {
  if (inspection.kind === "file") {
    if (inspection.content.trim().length > 0) {
      found.push(relativePath);
    }
    return;
  }
  if (inspection.kind === "symbolic_link" || inspection.kind === "unreadable" || inspection.kind === "changed") {
    unsafe.push(inspection.evidence);
  }
}
