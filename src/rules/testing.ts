import {
  inspectRepositoryFile,
  listRepositoryDirectory,
  type RepositoryFileInspection,
} from "../core/repository-fs.js";
import type { AuditRule, RuleEvaluation, ScanContext } from "../core/scanner.js";

const sourceExtensions = new Set([
  ".cjs",
  ".cts",
  ".go",
  ".java",
  ".js",
  ".jsx",
  ".mjs",
  ".mts",
  ".php",
  ".py",
  ".rb",
  ".rs",
  ".sh",
  ".ts",
  ".tsx",
]);

export const testingRules: readonly AuditRule[] = Object.freeze([
  Object.freeze({
    id: "automation.github-actions.workflow-present",
    category: "automation" as const,
    severity: "medium" as const,
    target: ".github/workflows/",
    description: "At least one non-empty GitHub Actions workflow file is present.",
    remediation: "Add a reviewed workflow under .github/workflows/ using a .yml or .yaml file. This check does not assess workflow security.",
    weight: 10,
    async evaluate({ repositoryRoot }: ScanContext): Promise<RuleEvaluation> {
      const directory = await listRepositoryDirectory(repositoryRoot, [".github", "workflows"]);
      if (directory.kind !== "directory") {
        return directory.kind === "missing"
          ? { status: "failed", evidence: "No .github/workflows directory was found." }
          : { status: "error", evidence: directory.evidence };
      }

      const validFiles: string[] = [];
      const errors: string[] = [];
      for (const entry of directory.entries) {
        if (!/\.ya?ml$/i.test(entry)) {
          continue;
        }
        const pathSegments = [".github", "workflows", entry];
        const inspection = await inspectRepositoryFile(repositoryRoot, pathSegments);
        if (inspection.kind === "file" && inspection.content.trim().length > 0) {
          validFiles.push(pathSegments.join("/"));
        } else if (inspection.kind !== "missing") {
          errors.push(inspection.kind === "file" ? `${entry} is empty.` : inspection.evidence);
        }
      }

      if (validFiles.length > 0) {
        return {
          status: "passed",
          evidence: `Found non-empty workflow file(s): ${validFiles.join(", ")}. YAML syntax and workflow permissions were not validated.`,
        };
      }
      if (errors.length > 0) {
        return { status: "error", evidence: `No workflow could be confirmed safely. ${errors[0]}` };
      }
      return {
        status: "failed",
        evidence: "No non-empty .yml or .yaml workflow file was found under .github/workflows/.",
      };
    },
  }),
  Object.freeze({
    id: "testing.configuration.detected",
    category: "testing" as const,
    severity: "medium" as const,
    target: "test files and test-runner configuration",
    description: "A test file, test directory, or recognized test-runner configuration is detectable.",
    remediation: "Add a test suite or a recognized test-runner configuration, and document how contributors can run it.",
    weight: 10,
    async evaluate({ repositoryRoot }: ScanContext): Promise<RuleEvaluation> {
      return detectTestSignals(repositoryRoot);
    },
  }),
]);

async function detectTestSignals(repositoryRoot: string): Promise<RuleEvaluation> {
  const root = await listRepositoryDirectory(repositoryRoot, []);
  if (root.kind !== "directory") {
    return { status: "error", evidence: root.evidence };
  }

  const signals: string[] = [];
  const unsafe: string[] = [];
  for (const entry of root.entries) {
    const lower = entry.toLowerCase();
    if (isKnownTestConfig(lower)) {
      const inspection = await inspectRepositoryFile(repositoryRoot, [entry]);
      recordTestFile(inspection, entry, signals, unsafe);
    }
    if (isTestFileName(lower)) {
      const inspection = await inspectRepositoryFile(repositoryRoot, [entry]);
      recordTestFile(inspection, entry, signals, unsafe);
    }
  }

  const packageFile = await inspectRepositoryFile(repositoryRoot, ["package.json"]);
  if (packageFile.kind === "file") {
    if (packageFile.truncated) {
      unsafe.push("package.json exceeds the inspection limit and its test script was not checked.");
    } else {
      try {
        const parsed: unknown = JSON.parse(packageFile.content);
        const testScript = getNpmTestScript(parsed);
        if (testScript && !/no test specified|no tests? found/i.test(testScript)) {
          signals.push("package.json scripts.test");
        }
      } catch {
        unsafe.push("package.json is not valid JSON and was not used as test evidence.");
      }
    }
  }

  for (const directoryName of ["tests", "test", "__tests__"]) {
    await inspectTestDirectory(repositoryRoot, [directoryName], signals, unsafe);
  }

  const uniqueSignals = [...new Set(signals)];
  if (uniqueSignals.length > 0) {
    return {
      status: "passed",
      evidence: `Detected test signals: ${uniqueSignals.join(", ")}. Tests were not executed by the auditor.`,
    };
  }
  if (unsafe.length > 0) {
    return { status: "error", evidence: `Test setup could not be fully inspected. ${unsafe[0]}` };
  }
  return {
    status: "failed",
    evidence: "No recognized test file, non-empty test directory file, test configuration, or package.json test script was found.",
  };
}

async function inspectTestDirectory(
  repositoryRoot: string,
  initialSegments: readonly string[],
  signals: string[],
  unsafe: string[],
): Promise<void> {
  const pending: { segments: readonly string[]; depth: number }[] = [
    { segments: initialSegments, depth: 0 },
  ];
  let visitedEntries = 0;

  while (pending.length > 0) {
    const current = pending.shift();
    if (!current) {
      continue;
    }
    const directory = await listRepositoryDirectory(repositoryRoot, current.segments);
    if (directory.kind !== "directory") {
      if (
        directory.kind === "symbolic_link" ||
        directory.kind === "unreadable" ||
        directory.kind === "limit_exceeded"
      ) {
        unsafe.push(directory.evidence);
      }
      continue;
    }

    for (const entry of directory.entries) {
      visitedEntries += 1;
      if (visitedEntries > 500) {
        unsafe.push("Test directory scan stopped after 500 entries.");
        return;
      }
      const segments = [...current.segments, entry];
      if (hasSourceExtension(entry)) {
        const inspection = await inspectRepositoryFile(repositoryRoot, segments);
        recordTestFile(inspection, segments.join("/"), signals, unsafe);
      } else if (current.depth < 2) {
        const child = await listRepositoryDirectory(repositoryRoot, segments);
        if (child.kind === "directory") {
          pending.push({ segments, depth: current.depth + 1 });
        } else if (
          child.kind === "symbolic_link" ||
          child.kind === "unreadable" ||
          child.kind === "limit_exceeded"
        ) {
          unsafe.push(child.evidence);
        }
      }
    }
  }
}

function isKnownTestConfig(name: string): boolean {
  return (
    /^(?:vitest|jest|playwright|mocha)\.config\.(?:[cm]?js|[cm]?ts)$/i.test(name) ||
    name === "pytest.ini" ||
    name === "tox.ini" ||
    name === ".mocharc.json" ||
    name === ".mocharc.yml" ||
    name === ".mocharc.yaml"
  );
}

function isTestFileName(name: string): boolean {
  return /\.(?:test|spec)\.(?:cjs|cts|go|java|js|jsx|mjs|mts|php|py|rb|rs|sh|ts|tsx)$/i.test(name);
}

function hasSourceExtension(name: string): boolean {
  const index = name.lastIndexOf(".");
  return index >= 0 && sourceExtensions.has(name.slice(index).toLowerCase());
}

function recordTestFile(
  inspection: RepositoryFileInspection,
  path: string,
  signals: string[],
  unsafe: string[],
): void {
  if (inspection.kind === "file" && inspection.content.trim().length > 0) {
    signals.push(path);
  } else if (inspection.kind === "symbolic_link" || inspection.kind === "unreadable" || inspection.kind === "changed") {
    unsafe.push(inspection.evidence);
  }
}

function getNpmTestScript(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const scripts = (value as { scripts?: unknown }).scripts;
  if (!scripts || typeof scripts !== "object" || Array.isArray(scripts)) {
    return undefined;
  }
  const testScript = (scripts as { test?: unknown }).test;
  return typeof testScript === "string" && testScript.trim().length > 0 ? testScript : undefined;
}
