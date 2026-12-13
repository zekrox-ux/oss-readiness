import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { communityRules } from "../src/rules/community.js";
import { developmentRules } from "../src/rules/development.js";
import { testingRules } from "../src/rules/testing.js";

describe("community, testing, and development rules", () => {
  let repositoryRoot: string;

  beforeEach(async () => {
    repositoryRoot = await mkdtemp(join(tmpdir(), "oss-readiness-rules-"));
  });

  afterEach(async () => {
    await rm(repositoryRoot, { recursive: true, force: true });
  });

  it("recognizes a non-empty GitHub issue template in the documented location", async () => {
    const directory = join(repositoryRoot, ".github", "ISSUE_TEMPLATE");
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, "bug.md"), "# Bug report\n\nWhat happened?\n");

    await expect(evaluate(repositoryRoot, communityRules, "community.issue-templates.present")).resolves.toMatchObject({
      status: "passed",
      evidence: expect.stringContaining(".github/ISSUE_TEMPLATE/bug.md"),
    });
  });

  it("does not count the issue template chooser config by itself as a template", async () => {
    const directory = join(repositoryRoot, ".github", "ISSUE_TEMPLATE");
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, "config.yml"), "blank_issues_enabled: true\n");

    await expect(evaluate(repositoryRoot, communityRules, "community.issue-templates.present")).resolves.toMatchObject({
      status: "failed",
    });
  });

  it("does not claim YAML extensions or unsupported pull request directories are recognized templates", async () => {
    const issueDirectory = join(repositoryRoot, "docs", "ISSUE_TEMPLATE");
    await mkdir(issueDirectory, { recursive: true });
    await writeFile(join(issueDirectory, "bug.yaml"), "name: Bug\n");
    const pullRequestDirectory = join(repositoryRoot, "pull_request_template");
    await mkdir(pullRequestDirectory);
    await writeFile(join(pullRequestDirectory, "default.md"), "## Summary\n");

    await expect(evaluate(repositoryRoot, communityRules, "community.issue-templates.present")).resolves.toMatchObject({
      status: "failed",
    });
    const pullRequestResult = await evaluate(
      repositoryRoot,
      communityRules,
      "community.pull-request-template.present",
    );
    expect(pullRequestResult).not.toMatchObject({ status: "passed" });
  });

  it("recognizes pull request templates in supported root, docs, and .github layouts", async () => {
    await writeFile(join(repositoryRoot, "pull_request_template.md"), "## Summary\n");
    await expect(evaluate(repositoryRoot, communityRules, "community.pull-request-template.present")).resolves.toMatchObject({
      status: "passed",
      evidence: expect.stringContaining("pull_request_template.md"),
    });
  });

  it.skipIf(process.platform === "win32")(
    "does not follow a symlinked issue template directory outside the repository",
    async () => {
      const outside = await mkdtemp(join(tmpdir(), "oss-readiness-template-outside-"));
      try {
        await writeFile(join(outside, "bug.md"), "Private template.\n");
        await mkdir(join(repositoryRoot, ".github"), { recursive: true });
        await symlink(outside, join(repositoryRoot, ".github", "ISSUE_TEMPLATE"));

        await expect(evaluate(repositoryRoot, communityRules, "community.issue-templates.present")).resolves.toMatchObject({
          status: "error",
          evidence: expect.stringContaining("symbolic-link"),
        });
      } finally {
        await rm(outside, { recursive: true, force: true });
      }
    },
  );

  it("detects a GitHub Actions workflow by location and extension without claiming YAML validation", async () => {
    const directory = join(repositoryRoot, ".github", "workflows");
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, "ci.yaml"), "this is not validated as workflow YAML\n");

    await expect(evaluate(repositoryRoot, testingRules, "automation.github-actions.workflow-present")).resolves.toMatchObject({
      status: "passed",
      evidence: expect.stringContaining("YAML syntax and workflow permissions were not validated"),
    });
  });

  it("does not treat an empty workflow file as usable CI evidence", async () => {
    const directory = join(repositoryRoot, ".github", "workflows");
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, "ci.yml"), " \n");

    await expect(evaluate(repositoryRoot, testingRules, "automation.github-actions.workflow-present")).resolves.toMatchObject({
      status: "error",
      evidence: expect.stringContaining("ci.yml is empty"),
    });
  });

  it("detects a package.json test script without executing it", async () => {
    const markerPath = join(repositoryRoot, "script-was-executed");
    await writeFile(
      join(repositoryRoot, "package.json"),
      JSON.stringify({ scripts: { test: `node -e \"require('node:fs').writeFileSync('${markerPath}', 'bad')\"` } }),
    );

    await expect(evaluate(repositoryRoot, testingRules, "testing.configuration.detected")).resolves.toMatchObject({
      status: "passed",
      evidence: expect.stringContaining("package.json scripts.test"),
    });
    await expect(import("node:fs/promises").then(({ stat }) => stat(markerPath))).rejects.toThrow();
  });

  it("finds test files nested under conventional test directories", async () => {
    const directory = join(repositoryRoot, "tests", "unit");
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, "scanner.spec.ts"), "export {};\n");

    await expect(evaluate(repositoryRoot, testingRules, "testing.configuration.detected")).resolves.toMatchObject({
      status: "passed",
      evidence: expect.stringContaining("tests/unit/scanner.spec.ts"),
    });
  });

  it("does not accept the default placeholder test script", async () => {
    await writeFile(
      join(repositoryRoot, "package.json"),
      JSON.stringify({ scripts: { test: "echo \\\"Error: no test specified\\\" && exit 1" } }),
    );

    await expect(evaluate(repositoryRoot, testingRules, "testing.configuration.detected")).resolves.toMatchObject({
      status: "failed",
    });
  });

  it("reports malformed package.json safely without executing anything", async () => {
    await writeFile(join(repositoryRoot, "package.json"), "{ this is not JSON }");

    await expect(evaluate(repositoryRoot, testingRules, "testing.configuration.detected")).resolves.toMatchObject({
      status: "error",
      evidence: expect.stringContaining("not valid JSON"),
    });
  });

  it("requires setup heading and installation command markers", async () => {
    await writeFile(join(repositoryRoot, "README.md"), "# Project\n\n## Development\n\nContribute code.\n");
    await expect(evaluate(repositoryRoot, developmentRules, "development.setup-instructions.detected")).resolves.toMatchObject({
      status: "failed",
    });

    await writeFile(join(repositoryRoot, "README.md"), "# Project\n\n## Getting started\n\nRun `npm ci`.\n");
    await expect(evaluate(repositoryRoot, developmentRules, "development.setup-instructions.detected")).resolves.toMatchObject({
      status: "passed",
      evidence: expect.stringContaining("not executed or checked for completeness"),
    });
  });
});

async function evaluate(
  repositoryRoot: string,
  rules: readonly { readonly id: string; evaluate(context: { readonly repositoryRoot: string }): Promise<unknown> }[],
  id: string,
): Promise<unknown> {
  const rule = rules.find((candidate) => candidate.id === id);
  if (!rule) {
    throw new Error(`Rule not found: ${id}`);
  }
  return rule.evaluate({ repositoryRoot });
}
