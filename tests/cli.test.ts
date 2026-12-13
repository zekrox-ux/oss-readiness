import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const cliEntry = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const requiredFiles = [
  "README.md",
  "LICENSE",
  "CONTRIBUTING.md",
  "CODE_OF_CONDUCT.md",
  "SECURITY.md",
];
const temporaryRepositories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryRepositories.splice(0).map((repositoryPath) =>
      rm(repositoryPath, { recursive: true, force: true }),
    ),
  );
});

describe("CLI repository audits", () => {
  it("passes 11/11 when all documented readiness signals exist and leaves the repository unchanged", async () => {
    const repositoryPath = await makeRepository("oss-readiness-complete-");
    const originalContents = new Map<string, string>();
    await writeRequiredFiles(repositoryPath);

    for (const file of requiredFiles) {
      originalContents.set(file, await readFile(join(repositoryPath, file), "utf8"));
    }
    const entriesBefore = (await readdir(repositoryPath)).sort();

    const result = runAudit(repositoryPath);

    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toContain("11/11 checks passed.");
    expect((await readdir(repositoryPath)).sort()).toEqual(entriesBefore);
    for (const [file, contents] of originalContents) {
      await expect(readFile(join(repositoryPath, file), "utf8")).resolves.toBe(contents);
    }
  });

  it("handles repository paths containing spaces", async () => {
    const repositoryPath = await makeRepository("oss readiness with spaces-");
    await writeRequiredFiles(repositoryPath);

    const result = runAudit(repositoryPath);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(repositoryPath);
    expect(result.stdout).toContain("11/11 checks passed.");
  });

  it("emits valid JSON and Markdown report formats", async () => {
    const repositoryPath = await makeRepository("oss-readiness-formats-");
    await writeRequiredFiles(repositoryPath);

    const jsonResult = runAudit(repositoryPath, "json");
    expect(jsonResult.status, jsonResult.stdout + jsonResult.stderr).toBe(0);
    expect(JSON.parse(jsonResult.stdout)).toMatchObject({
      schemaVersion: "1.0.0",
      repository: { root: await realpath(repositoryPath) },
      rulesExecuted: expect.any(Array),
      score: { scorePercent: 100 },
    });

    const markdownResult = runAudit(repositoryPath, "markdown");
    expect(markdownResult.status, markdownResult.stdout + markdownResult.stderr).toBe(0);
    expect(markdownResult.stdout).toContain("# OSS Readiness report:");
    expect(markdownResult.stdout).toContain("## Findings");
    expect(markdownResult.stdout).toContain("## Checks");
  });

  it("reports missing documentation and exits with status 1", async () => {
    const repositoryPath = await makeRepository("oss-readiness-incomplete-");
    await writeFile(join(repositoryPath, "README.md"), "Project summary.\n");
    await writeFile(join(repositoryPath, "LICENSE"), "License text.\n");

    const result = runAudit(repositoryPath);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("2/11 checks passed.");
    expect(result.stdout).toContain("FAIL CONTRIBUTING.md — CONTRIBUTING.md is missing.");
    expect(result.stdout).toContain("FAIL CODE_OF_CONDUCT.md — CODE_OF_CONDUCT.md is missing.");
    expect(result.stdout).toContain("FAIL SECURITY.md — SECURITY.md is missing.");
  });

  it("rejects a nonexistent repository directory", async () => {
    const parent = await makeRepository("oss-readiness-missing-parent-");
    const missingPath = join(parent, "not-a-repository");

    const result = runAudit(missingPath);

    expect(result.status).toBe(2);
    expect(result.stderr).toContain(`Cannot access repository directory ${missingPath}`);
  });
});

async function makeRepository(prefix: string): Promise<string> {
  const repositoryPath = await mkdtemp(join(tmpdir(), prefix));
  temporaryRepositories.push(repositoryPath);
  return repositoryPath;
}

async function writeRequiredFiles(repositoryPath: string): Promise<void> {
  for (const file of requiredFiles) {
    const contents =
      file === "README.md"
        ? "# Fixture Project\n\nA short project overview.\n\n## Getting Started\n\n```sh\nnpm install\n```\n"
        : file === "CONTRIBUTING.md"
          ? "# Contributing\n\n## Development setup\n\nRun `npm ci`, then `npm test`.\n"
          : `Sample content for ${file}.\n`;
    await writeFile(join(repositoryPath, file), contents);
  }

  await mkdir(join(repositoryPath, ".github", "ISSUE_TEMPLATE"), { recursive: true });
  await writeFile(join(repositoryPath, ".github", "ISSUE_TEMPLATE", "bug.md"), "# Bug report\n\nDescribe the issue.\n");
  await writeFile(join(repositoryPath, ".github", "pull_request_template.md"), "## Summary\n\nDescribe the change.\n");
  await mkdir(join(repositoryPath, ".github", "workflows"), { recursive: true });
  await writeFile(join(repositoryPath, ".github", "workflows", "ci.yml"), "name: CI\non: [push]\njobs: {}\n");
  await mkdir(join(repositoryPath, "tests"), { recursive: true });
  await writeFile(join(repositoryPath, "tests", "example.test.ts"), "export {};\n");
}

function runAudit(repositoryPath: string, format?: "json" | "markdown") {
  const formatArguments = format ? ["--format", format] : [];
  return spawnSync(process.execPath, ["--import", "tsx", cliEntry, ...formatArguments, repositoryPath], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 15_000,
  });
}
