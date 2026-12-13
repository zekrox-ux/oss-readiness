import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
let tempRoot: string | undefined;
let consumerRoot: string;
let passingRepository: string;
let failingRepository: string;
let installedPackageRoot: string;
let installedCli: string;
let installedBin: string;
let packagedPaths: string[];

beforeAll(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), "oss-readiness-release-"));
  const packDirectory = join(tempRoot, "packed");
  const cacheDirectory = join(tempRoot, "npm-cache");
  consumerRoot = join(tempRoot, "consumer");
  await Promise.all([mkdir(packDirectory), mkdir(cacheDirectory), mkdir(consumerRoot)]);

  const packResult = runNpm(
    ["pack", "--json", "--offline", "--cache", cacheDirectory, "--pack-destination", packDirectory],
    projectRoot,
  );
  expect(packResult.status, packResult.stdout + packResult.stderr).toBe(0);
  const packMetadata = JSON.parse(packResult.stdout) as {
    filename: string;
    files: { path: string }[];
  }[];
  const packedArtifact = packMetadata[0];
  if (!packedArtifact) throw new Error("npm pack returned no package metadata.");
  packagedPaths = packedArtifact.files.map((file) => file.path);

  const packageMetadata = JSON.parse(await readFile(join(projectRoot, "package.json"), "utf8")) as {
    bin: Record<string, string>;
    engines: { node: string };
    exports: Record<string, unknown>;
    files: string[];
    license: string;
    main: string;
    name: string;
    repository: { type: string; url: string };
    type: string;
    types: string;
    version: string;
  };
  expect(packageMetadata.name).toBe("oss-readiness");
  expect(packageMetadata.version).toBe("0.1.0");
  expect(packageMetadata.type).toBe("module");
  expect(packageMetadata.license).toBe("MIT");
  expect(packageMetadata.repository.url).toBe("git+https://github.com/zekrox-ux/oss-readiness.git");
  expect(packageMetadata.engines.node).toBe("^24.0.0 || ^26.0.0");
  expect(packageMetadata.bin["oss-readiness"]).toBe("./dist/cli.js");
  expect(packageMetadata.main).toBe("./dist/index.js");
  expect(packageMetadata.types).toBe("./dist/index.d.ts");
  expect(packageMetadata.exports["."]).toEqual({ types: "./dist/index.d.ts", import: "./dist/index.js" });
  expect(packageMetadata.exports["./schema"]).toBe("./schemas/audit-report-v1.schema.json");
  expect(packageMetadata).not.toHaveProperty("dependencies");
  expect(packageMetadata.files).toEqual(["dist", "schemas", "docs/scoring.md"]);

  expect(packagedPaths).toContain("package.json");
  expect(packagedPaths).toContain("README.md");
  expect(packagedPaths).toContain("LICENSE");
  expect(packagedPaths).toContain("dist/cli.js");
  expect(packagedPaths).toContain("dist/index.js");
  expect(packagedPaths).toContain("dist/index.d.ts");
  expect(packagedPaths).toContain("schemas/audit-report-v1.schema.json");
  expect(packagedPaths).toContain("docs/scoring.md");
  expect(packagedPaths.every(isAllowedPackageFile)).toBe(true);
  const compiledFiles = (await listTypeScriptFiles(join(projectRoot, "src"))).flatMap((sourcePath) => {
    const outputPath = relative(projectRoot, sourcePath).split(sep).join("/").replace(/^src\//, "dist/").replace(/\.ts$/, "");
    return [`${outputPath}.js`, `${outputPath}.d.ts`];
  });
  expect([...packagedPaths].sort()).toEqual(
    ["package.json", "README.md", "LICENSE", "docs/scoring.md", "schemas/audit-report-v1.schema.json", ...compiledFiles].sort(),
  );
  expect(packagedPaths.some((path) => path.startsWith("dist/checks/"))).toBe(false);
  expect(packagedPaths).not.toContain("dist/core/check.js");
  expect(packagedPaths).not.toContain("dist/core/run-checks.js");

  const tarballPath = join(packDirectory, packedArtifact.filename);
  await writeFile(
    join(consumerRoot, "package.json"),
    JSON.stringify({ name: "cli-consumer", private: true, type: "module" }),
  );
  const installResult = runNpm(
    [
      "install",
      tarballPath,
      "--offline",
      "--no-audit",
      "--no-fund",
      "--ignore-scripts",
      "--cache",
      cacheDirectory,
    ],
    consumerRoot,
  );
  expect(installResult.status, installResult.stdout + installResult.stderr).toBe(0);

  installedPackageRoot = join(consumerRoot, "node_modules", "oss-readiness");
  installedCli = join(installedPackageRoot, packageMetadata.bin["oss-readiness"]!.replace(/^\.\//, ""));
  installedBin = join(consumerRoot, "node_modules", ".bin", process.platform === "win32" ? "oss-readiness.cmd" : "oss-readiness");
  expect((await readFile(join(installedPackageRoot, "package.json"), "utf8")).length).toBeGreaterThan(0);
  expect(packagedPaths.some((path) => path.startsWith("src/") || path.startsWith("tests/"))).toBe(false);

  if (process.platform !== "win32") {
    expect(await realpath(installedBin)).toBe(await realpath(installedCli));
  }

  passingRepository = join(tempRoot, "fixtures", "passing-repository");
  failingRepository = join(tempRoot, "fixtures", "failing-repository");
  await Promise.all([mkdir(passingRepository, { recursive: true }), mkdir(failingRepository, { recursive: true })]);
  await writeCompleteRepository(passingRepository);
  await writeFile(join(failingRepository, "README.md"), "# Partial project\n\nOnly a short overview.\n");
  await writeFile(join(failingRepository, "LICENSE"), "License text.\n");
}, 120_000);

afterAll(async () => {
  if (tempRoot) await rm(tempRoot, { recursive: true, force: true });
});

describe("release package and installed CLI", () => {
  it("includes only runtime files and required package metadata", () => {
    expect(packagedPaths.every(isAllowedPackageFile)).toBe(true);
    expect(packagedPaths.some((path) => /(?:^|\/)(?:\.env|\.git|node_modules|tests|coverage)(?:\/|$)/i.test(path))).toBe(
      false,
    );
    expect(packagedPaths.some((path) => /\.(?:pem|key|tgz)$/i.test(path))).toBe(false);
  });

  it("installs the CLI bin and prints help without accessing repository sources", () => {
    const result = runInstalledCli(["--help"]);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toContain("Usage: oss-readiness");
  });

  it("audits a passing repository and returns clean JSON and Markdown reports", () => {
    const textResult = runInstalledCli([passingRepository]);
    expect(textResult.status, textResult.stdout + textResult.stderr).toBe(0);
    expect(textResult.stdout).toContain("11/11 checks passed.");

    const jsonResult = runInstalledCli([passingRepository, "--format", "json"]);
    expect(jsonResult.status, jsonResult.stdout + jsonResult.stderr).toBe(0);
    expect(JSON.parse(jsonResult.stdout)).toMatchObject({
      schemaVersion: "1.0.0",
      rulesExecuted: expect.arrayContaining([expect.objectContaining({ id: "docs.readme.present" })]),
      findings: [],
      score: { scorePercent: 100 },
    });

    const markdownResult = runInstalledCli([passingRepository, "--format", "markdown"]);
    expect(markdownResult.status, markdownResult.stdout + markdownResult.stderr).toBe(0);
    expect(markdownResult.stdout).toContain("# OSS Readiness report:");
    expect(markdownResult.stdout).toContain("## Score breakdown");
    expect(markdownResult.stdout).toContain("## Checks");
  });

  it("returns exit code 1 and useful reports for an incomplete repository", () => {
    const textResult = runInstalledCli([failingRepository]);
    expect(textResult.status).toBe(1);
    expect(textResult.stdout).toContain("FAIL CONTRIBUTING.md");

    const jsonResult = runInstalledCli([failingRepository, "--format", "json"]);
    expect(jsonResult.status).toBe(1);
    const report = JSON.parse(jsonResult.stdout) as { findings: { target: string }[]; score: { scorePercent: number } };
    expect(report.findings.some((finding) => finding.target === "CONTRIBUTING.md")).toBe(true);
    expect(report.score.scorePercent).toBeLessThan(100);

    const markdownResult = runInstalledCli([failingRepository, "--format", "markdown"]);
    expect(markdownResult.status).toBe(1);
    expect(markdownResult.stdout).toContain("## Findings");
    expect(markdownResult.stdout).toContain("CONTRIBUTING.md");
  });

  it("returns exit code 2 for a nonexistent repository", () => {
    const result = runInstalledCli([join(tempRoot!, "does-not-exist")]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("Cannot access repository directory");
  });

  it("exposes the reusable scanner API from the installed package", () => {
    const script = [
      "import { repositoryRules, scanRepository } from 'oss-readiness';",
      "const report = await scanRepository(process.env.OSS_READINESS_FIXTURE, repositoryRules);",
      "process.stdout.write(JSON.stringify({ count: report.rulesExecuted.length, version: report.schemaVersion }));",
    ].join("\n");
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: consumerRoot,
      encoding: "utf8",
      env: { ...process.env, OSS_READINESS_FIXTURE: passingRepository },
      timeout: 15_000,
    });

    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ count: 11, version: "1.0.0" });
  });

  it("ships declarations that a TypeScript consumer can resolve", async () => {
    const consumerSource = join(consumerRoot, "consumer.ts");
    await writeFile(
      consumerSource,
      'import { repositoryRules, scanRepository } from "oss-readiness";\n' +
        'const report = await scanRepository(".", repositoryRules);\n' +
        "report.score.scorePercent satisfies number | null;\n",
    );
    const tscPath = join(projectRoot, "node_modules", "typescript", "bin", "tsc");
    const result = spawnSync(
      process.execPath,
      [
        tscPath,
        "--noEmit",
        "--strict",
        "--target",
        "ES2022",
        "--module",
        "NodeNext",
        "--moduleResolution",
        "NodeNext",
        "--skipLibCheck",
        consumerSource,
      ],
      { cwd: consumerRoot, encoding: "utf8", timeout: 30_000 },
    );

    expect(result.status, result.stdout + result.stderr).toBe(0);
  });

  it("runs build and tests in CI on every Node version declared by the package", async () => {
    const packageMetadata = JSON.parse(await readFile(join(projectRoot, "package.json"), "utf8")) as {
      engines: { node: string };
    };
    const workflow = await readFile(join(projectRoot, ".github", "workflows", "ci.yml"), "utf8");

    expect(packageMetadata.engines.node).toBe("^24.0.0 || ^26.0.0");
    expect(workflow).toMatch(/node-version:\s*\[24,\s*26\]/);
    expect(workflow).toContain("run: npm run build");
    expect(workflow).toContain("run: npm test");
  });
});

function isAllowedPackageFile(path: string): boolean {
  return (
    path === "package.json" ||
    path === "README.md" ||
    path === "LICENSE" ||
    path.startsWith("dist/") ||
    path.startsWith("schemas/") ||
    path === "docs/scoring.md"
  );
}

async function listTypeScriptFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = join(directory, entry.name);
      if (entry.isDirectory()) return listTypeScriptFiles(entryPath);
      return entry.isFile() && entry.name.endsWith(".ts") ? [entryPath] : [];
    }),
  );
  return nested.flat();
}

function runNpm(args: string[], cwd: string) {
  const npmCli = process.env.npm_execpath;
  const command = npmCli ? process.execPath : process.platform === "win32" ? "npm.cmd" : "npm";
  const commandArgs = npmCli ? [npmCli, ...args] : args;
  return spawnSync(command, commandArgs, {
    cwd,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
    shell: !npmCli && process.platform === "win32",
    timeout: 120_000,
  });
}

function runInstalledCli(args: string[]) {
  const command = process.platform === "win32" ? process.execPath : installedBin;
  const commandArgs = process.platform === "win32" ? [installedCli, ...args] : args;
  return spawnSync(command, commandArgs, {
    cwd: consumerRoot,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
    timeout: 15_000,
  });
}

async function writeCompleteRepository(repository: string): Promise<void> {
  const requiredFiles: Record<string, string> = {
    "README.md": "# Fixture Project\n\nA short project overview.\n\n## Getting Started\n\nRun `npm install`.\n",
    "LICENSE": "License text.\n",
    "CONTRIBUTING.md": "# Contributing\n\n## Development setup\n\nRun `npm ci` and `npm test`.\n",
    "CODE_OF_CONDUCT.md": "Community expectations.\n",
    "SECURITY.md": "Report vulnerabilities privately.\n",
  };
  for (const [name, content] of Object.entries(requiredFiles)) {
    await writeFile(join(repository, name), content);
  }
  await mkdir(join(repository, ".github", "ISSUE_TEMPLATE"), { recursive: true });
  await writeFile(join(repository, ".github", "ISSUE_TEMPLATE", "bug.md"), "# Bug report\nDescribe the problem.\n");
  await writeFile(join(repository, ".github", "pull_request_template.md"), "## Summary\nDescribe the change.\n");
  await mkdir(join(repository, ".github", "workflows"), { recursive: true });
  await writeFile(join(repository, ".github", "workflows", "ci.yml"), "name: CI\non: [push]\njobs: {}\n");
  await mkdir(join(repository, "tests"), { recursive: true });
  await writeFile(join(repository, "tests", "sample.test.ts"), "export {};\n");
}
