import {
  chmod,
  lstat,
  mkdtemp,
  mkdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveRepositoryRoot } from "../src/core/configuration.js";
import { inspectRepositoryFile, listRepositoryDirectory } from "../src/core/repository-fs.js";
import { scanRepository } from "../src/core/scanner.js";
import { documentationRules } from "../src/rules/documentation.js";

const requiredFiles = [
  "README.md",
  "LICENSE",
  "CONTRIBUTING.md",
  "CODE_OF_CONDUCT.md",
  "SECURITY.md",
];

describe("repository file inspection and documentation rules", () => {
  let repositoryPath: string;

  beforeEach(async () => {
    repositoryPath = await mkdtemp(join(tmpdir(), "oss-readiness-"));
  });

  afterEach(async () => {
    await rm(repositoryPath, { recursive: true, force: true });
  });

  it("defines five stable documentation rules with unique IDs", () => {
    expect(documentationRules.map((rule) => rule.target)).toEqual(requiredFiles);
    expect(new Set(documentationRules.map((rule) => rule.id)).size).toBe(5);
  });

  it("passes when all five required files exist with content", async () => {
    await writeRequiredFiles(repositoryPath);

    const report = await scanRepository(repositoryPath, documentationRules);

    expect(report.rulesExecuted).toHaveLength(5);
    expect(report.rulesExecuted.every((rule) => rule.status === "passed")).toBe(true);
    expect(report.findings).toEqual([]);
    expect(report.score.scorePercent).toBe(100);
  });

  it("reports only the missing files in an incomplete repository", async () => {
    await writeFile(join(repositoryPath, "README.md"), "Project summary.\n");
    await writeFile(join(repositoryPath, "LICENSE"), "License text.\n");

    const report = await scanRepository(repositoryPath, documentationRules);

    expect(report.findings.map((finding) => finding.target)).toEqual([
      "CONTRIBUTING.md",
      "CODE_OF_CONDUCT.md",
      "SECURITY.md",
    ]);
    expect(report.score.scorePercent).toBe(40);
    expect(report.recommendations).toHaveLength(3);
    expect(report.findings.every((finding) => finding.evidence && finding.recommendedRemediation)).toBe(true);
  });

  it("fails empty or whitespace-only documentation", async () => {
    await writeFile(join(repositoryPath, "README.md"), " \n\t ");

    await expect(inspectRepositoryFile(repositoryPath, ["README.md"])).resolves.toMatchObject({
      kind: "file",
      content: " \n\t ",
      truncated: false,
    });
    const report = await scanRepository(repositoryPath, documentationRules);
    expect(report.findings.find((finding) => finding.target === "README.md")?.evidence).toBe(
      "README.md is empty or contains only whitespace.",
    );
  });

  it("reports a directory where a required file should be", async () => {
    await mkdir(join(repositoryPath, "LICENSE"));

    await expect(inspectRepositoryFile(repositoryPath, ["LICENSE"])).resolves.toMatchObject({
      kind: "directory",
      evidence: "LICENSE is a directory, not a file.",
    });
  });

  it("reports a missing file without throwing", async () => {
    await expect(inspectRepositoryFile(repositoryPath, ["README.md"])).resolves.toMatchObject({
      kind: "missing",
      evidence: "README.md does not exist.",
    });
  });

  it("rejects paths that could leave the repository root", async () => {
    await expect(inspectRepositoryFile(repositoryPath, ["..", "outside.md"])).resolves.toMatchObject({
      kind: "invalid_path",
    });
    await expect(inspectRepositoryFile(repositoryPath, ["folder\\outside.md"])).resolves.toMatchObject({
      kind: "invalid_path",
    });
    await expect(inspectRepositoryFile(repositoryPath, ["/tmp/outside.md"])).resolves.toMatchObject({
      kind: "invalid_path",
    });
    await expect(inspectRepositoryFile(repositoryPath, ["C:outside.md"])).resolves.toMatchObject({
      kind: "invalid_path",
    });
  });

  it.skipIf(process.platform === "win32")(
    "does not follow symbolic links to files outside the repository",
    async () => {
      const externalDirectory = await mkdtemp(join(tmpdir(), "oss-readiness-external-"));
      const externalFile = join(externalDirectory, "private.md");

      try {
        await writeFile(externalFile, "Private content outside the repository.\n");
        await symlink(externalFile, join(repositoryPath, "README.md"));

        await expect(inspectRepositoryFile(repositoryPath, ["README.md"])).resolves.toMatchObject({
          kind: "symbolic_link",
        });
      } finally {
        await rm(externalDirectory, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "reports unreadable files without reading their contents",
    async () => {
      const filePath = join(repositoryPath, "README.md");
      await writeFile(filePath, "Private documentation.\n");
      await chmod(filePath, 0o000);

      try {
        await expect(inspectRepositoryFile(repositoryPath, ["README.md"])).resolves.toMatchObject({
          kind: "unreadable",
          evidence: expect.stringContaining("EACCES"),
        });
      } finally {
        await chmod(filePath, 0o600);
      }
    },
  );

  it("limits file content inspection to one mebibyte", async () => {
    const contents = "a".repeat(1024 * 1024 + 1);
    await writeFile(join(repositoryPath, "README.md"), contents);

    const result = await inspectRepositoryFile(repositoryPath, ["README.md"]);

    expect(result.kind).toBe("file");
    if (result.kind === "file") {
      expect(result.content).toHaveLength(1024 * 1024);
      expect(result.truncated).toBe(true);
    }
  });

  it("stops directory listings after the configured safe limit", async () => {
    const batches = 21;
    for (let batch = 0; batch < batches; batch += 1) {
      const files = Array.from({ length: 250 }, (_, index) => {
        const fileIndex = batch * 250 + index;
        return writeFile(join(repositoryPath, `entry-${fileIndex}.txt`), "");
      });
      await Promise.all(files);
    }

    await expect(listRepositoryDirectory(repositoryPath, [])).resolves.toMatchObject({
      kind: "limit_exceeded",
      evidence: expect.stringContaining("5000 entries"),
    });
  });

  it("validates the selected repository directory", async () => {
    const root = await resolveRepositoryRoot(repositoryPath);
    await expect(realpath(repositoryPath)).resolves.toBe(root);

    await expect(resolveRepositoryRoot(join(repositoryPath, "missing"))).rejects.toThrow(
      "Cannot access repository directory",
    );
  });

  it("does not change scanned files", async () => {
    const filePath = join(repositoryPath, "README.md");
    const contents = "Original content.\n";
    await writeFile(filePath, contents);
    const before = await lstat(filePath);

    await inspectRepositoryFile(repositoryPath, ["README.md"]);

    const after = await lstat(filePath);
    await expect(readFile(filePath, "utf8")).resolves.toBe(contents);
    expect(after.mtimeMs).toBe(before.mtimeMs);
  });
});

async function writeRequiredFiles(repositoryRoot: string): Promise<void> {
  for (const file of requiredFiles) {
    await writeFile(join(repositoryRoot, file), `Sample content for ${file}.\n`);
  }
}
