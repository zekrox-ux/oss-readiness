import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RuleExecution } from "../src/types/report.js";
import { calculateScore } from "../src/core/scoring.js";
import { scanRepository } from "../src/core/scanner.js";
import { developmentRules } from "../src/rules/development.js";
import { documentationRules, readmeStructureRule } from "../src/rules/documentation.js";

describe("transparent score calculation", () => {
  let repositoryRoot: string;

  beforeEach(async () => {
    repositoryRoot = await mkdtemp(join(tmpdir(), "oss-readiness-score-"));
  });

  afterEach(async () => {
    await rm(repositoryRoot, { recursive: true, force: true });
  });

  it("awards passing weights, counts errors as zero, and excludes not-applicable rules", () => {
    const rules: RuleExecution[] = [
      execution("docs.pass", "documentation", "passed", 10),
      execution("docs.fail", "documentation", "failed", 10),
      execution("docs.error", "documentation", "error", 5),
      execution("docs.na", "documentation", "not_applicable", 50),
      execution("testing.pass", "testing", "passed", 15),
    ];

    expect(calculateScore(rules)).toEqual({
      scope: "documentation-and-maintenance-signals-only",
      scorePercent: 63,
      pointsEarned: 25,
      pointsAvailable: 40,
      categories: [
        {
          category: "documentation",
          pointsEarned: 10,
          pointsAvailable: 25,
          scorePercent: 40,
          passed: 1,
          failed: 1,
          errored: 1,
          notApplicable: 1,
        },
        {
          category: "testing",
          pointsEarned: 15,
          pointsAvailable: 15,
          scorePercent: 100,
          passed: 1,
          failed: 0,
          errored: 0,
          notApplicable: 0,
        },
      ],
    });
  });

  it("returns null when every rule is not applicable", () => {
    expect(calculateScore([execution("testing.na", "testing", "not_applicable", 10)])).toMatchObject({
      scope: "documentation-and-maintenance-signals-only",
      scorePercent: null,
      pointsEarned: 0,
      pointsAvailable: 0,
      categories: [{ scorePercent: null, notApplicable: 1 }],
    });
  });

  it("does not penalize missing README content twice", async () => {
    const rules = [...documentationRules, readmeStructureRule, ...developmentRules];
    const report = await scanRepository(repositoryRoot, rules);

    expect(report.findings).toHaveLength(5);
    expect(report.rulesExecuted.find((rule) => rule.id === "docs.readme.structure")?.status).toBe(
      "not_applicable",
    );
    expect(
      report.rulesExecuted.find((rule) => rule.id === "development.setup-instructions.detected")?.status,
    ).toBe("not_applicable");
    expect(report.score.pointsAvailable).toBe(50);
  });
});

function execution(
  id: string,
  category: RuleExecution["category"],
  status: RuleExecution["status"],
  weight: number,
): RuleExecution {
  return {
    id,
    category,
    severity: "low",
    target: id,
    status,
    description: id,
    evidence: id,
    weight,
  };
}
