import { auditRepositoryCommand } from "./commands/audit.js";
import { renderJsonReport } from "./reporters/json.js";
import { renderMarkdownReport } from "./reporters/markdown.js";
import { renderTerminalReport } from "./reporters/terminal.js";

type OutputFormat = "text" | "json" | "markdown";

export async function runCli(args: readonly string[] = process.argv.slice(2)): Promise<number> {
  const parsed = parseArguments(args);
  if (parsed.help) {
    process.stdout.write("Usage: oss-readiness [repository-directory] [--format text|json|markdown]\n");
    return 0;
  }
  if (parsed.error) {
    process.stderr.write(`${parsed.error}\n`);
    return 2;
  }

  try {
    const report = await auditRepositoryCommand(parsed.repositoryPath);
    const rendered =
      parsed.format === "json"
        ? renderJsonReport(report)
        : parsed.format === "markdown"
          ? renderMarkdownReport(report)
          : renderTerminalReport(report);
    process.stdout.write(rendered);
    return report.findings.length === 0 ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    return 2;
  }
}

function parseArguments(args: readonly string[]): {
  repositoryPath: string;
  format: OutputFormat;
  help: boolean;
  error?: string;
} {
  let repositoryPath: string | undefined;
  let format: OutputFormat = "text";
  let optionsEnded = false;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === undefined) {
      continue;
    }
    if (!optionsEnded && argument === "--") {
      optionsEnded = true;
      continue;
    }
    if (!optionsEnded && (argument === "--help" || argument === "-h")) {
      return { repositoryPath: ".", format, help: true };
    }
    if (!optionsEnded && argument === "--format") {
      const value = args[index + 1];
      if (!value || !isOutputFormat(value)) {
        return { repositoryPath: ".", format, help: false, error: "Expected --format text, json, or markdown." };
      }
      format = value;
      index += 1;
      continue;
    }
    if (!optionsEnded && argument.startsWith("--format=")) {
      const value = argument.slice("--format=".length);
      if (!isOutputFormat(value)) {
        return { repositoryPath: ".", format, help: false, error: "Expected --format text, json, or markdown." };
      }
      format = value;
      continue;
    }
    if (!optionsEnded && argument.startsWith("-")) {
      return { repositoryPath: ".", format, help: false, error: `Unknown option: ${argument}` };
    }
    if (repositoryPath !== undefined) {
      return { repositoryPath: ".", format, help: false, error: "Only one repository directory may be provided." };
    }
    repositoryPath = argument;
  }

  return { repositoryPath: repositoryPath ?? ".", format, help: false };
}

function isOutputFormat(value: string): value is OutputFormat {
  return value === "text" || value === "json" || value === "markdown";
}
