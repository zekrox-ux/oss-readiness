import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { renderJsonReport } from "../src/cli/reporters/json.js";
import { renderMarkdownReport } from "../src/cli/reporters/markdown.js";
import { scanRepository } from "../src/core/scanner.js";
import { getAuditReportValidationErrors } from "../src/core/report-validation.js";
import { repositoryRules } from "../src/rules/index.js";
import type { AuditRule } from "../src/core/scanner.js";

const repositories: string[] = [];

afterEach(async () => {
  await Promise.all(repositories.splice(0).map((repository) => rm(repository, { recursive: true, force: true })));
});

describe("versioned report and exporters", () => {
  it("produces valid JSON that is reusable by another interface", async () => {
    const repository = await makeRepository();
    const report = await scanRepository(repository, repositoryRules);
    const parsed: unknown = JSON.parse(renderJsonReport(report));
    const packageMetadata = JSON.parse(await readFile(join(process.cwd(), "package.json"), "utf8")) as {
      version: string;
    };

    expect(getAuditReportValidationErrors(parsed)).toEqual([]);
    expect(report.tool.version).toBe(packageMetadata.version);
    expect(parsed).toMatchObject({
      schemaVersion: "1.0.0",
      repository: { name: expect.any(String), root: await realpath(repository) },
      tool: { name: "OSS Readiness", version: expect.any(String) },
      rulesExecuted: expect.any(Array),
      findings: expect.any(Array),
      score: {
        scope: "documentation-and-maintenance-signals-only",
        scorePercent: expect.any(Number),
        categories: expect.any(Array),
      },
      recommendations: expect.any(Array),
    });
  });

  it("rejects reports with a stale score or unknown schema version", async () => {
    const report = await scanRepository(await makeRepository(), repositoryRules);
    const staleScore = JSON.parse(JSON.stringify(report)) as Record<string, unknown>;
    const score = staleScore.score as Record<string, unknown>;
    score.pointsEarned = Number(score.pointsEarned) + 1;
    const unknownVersion = structuredClone(report);
    (unknownVersion as { schemaVersion: string }).schemaVersion = "2.0.0";

    expect(getAuditReportValidationErrors(staleScore)).toContain("score breakdown does not match the executed rules");
    expect(getAuditReportValidationErrors(unknownVersion)).toContain("schemaVersion is unsupported");
    expect(() => renderJsonReport(staleScore as never)).toThrow("Invalid OSS Readiness report");
  });

  it("accepts equivalent category breakdowns regardless of their JSON array order", async () => {
    const report = await scanRepository(await makeRepository(), repositoryRules);
    const reordered = JSON.parse(JSON.stringify(report)) as Record<string, unknown>;
    const score = reordered.score as { categories: unknown[] };
    score.categories.reverse();

    expect(getAuditReportValidationErrors(reordered)).toEqual([]);
  });

  it("renders Markdown and escapes repository-controlled text", async () => {
    const repository = await makeRepository("oss-readiness-<unsafe>-");
    const report = await scanRepository(repository, repositoryRules);
    const markdown = renderMarkdownReport(report);

    expect(markdown).toContain("# OSS Readiness report:");
    expect(markdown).toContain("## Findings");
    expect(markdown).toContain("## Recommendations");
    expect(markdown).toContain("## Score breakdown");
    expect(markdown).toContain("not a security rating");
    expect(markdown).toContain("Calculation: round(100");
    expect(markdown).toContain("## Checks");
    expect(markdown).toContain("- **Score:**");
    expect(markdown).toContain("&lt;unsafe&gt;");
    expect(markdown).not.toContain("<unsafe>");
  });

  it("marks a report with no applicable rules as not scored", async () => {
    const rule: AuditRule = {
      id: "example.not-applicable",
      category: "documentation",
      severity: "info",
      target: "README.md",
      description: "No check is applicable.",
      remediation: "No action is needed.",
      weight: 10,
      async evaluate() {
        return { status: "not_applicable", evidence: "This fixture intentionally skips the check." };
      },
    };
    const report = await scanRepository(await makeRepository(), [rule]);
    const markdown = renderMarkdownReport(report);

    expect(report.score.scorePercent).toBeNull();
    expect(markdown).toContain("**Score:** Not scored");
    expect(markdown).toContain("not scored because no rules were applicable");
  });

  it("keeps untrusted finding text from adding Markdown or HTML blocks", async () => {
    const repository = await makeRepository();
    const hostileRule: AuditRule = {
      id: "example.hostile-output",
      category: "documentation",
      severity: "info",
      target: "README.md",
      description: "Missing text\n# injected heading",
      remediation: "Review the file.",
      weight: 1,
      async evaluate() {
        return { status: "failed", evidence: "<script>alert(1)</script> | extra\nrow" };
      },
    };
    const report = await scanRepository(repository, [hostileRule]);
    const markdown = renderMarkdownReport(report);

    expect(markdown).not.toContain("<script>");
    expect(markdown).not.toContain("\n# injected heading");
    expect(markdown).toContain("&lt;script&gt;");
    expect(markdown).toContain("\\| extra row");
  });

  it("ships a parseable JSON Schema for report version 1", async () => {
    const schemaPath = join(process.cwd(), "schemas", "audit-report-v1.schema.json");
    const schema: unknown = JSON.parse(await readFile(schemaPath, "utf8"));

    expect(schema).toMatchObject({
      $schema: "https://json-schema.org/draft/2020-12/schema",
      title: "OSS Readiness audit report v1",
      properties: { schemaVersion: { const: "1.0.0" } },
    });
  });
});

async function makeRepository(prefix = "oss-readiness-report-"): Promise<string> {
  const repository = await mkdtemp(join(tmpdir(), prefix));
  repositories.push(repository);
  return repository;
}
