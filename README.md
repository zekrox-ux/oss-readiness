# OSS Readiness

OSS Readiness is a read-only toolkit that checks for useful open-source
documentation, contributor onboarding, development setup, test signals, and
GitHub community automation. It reports visible repository signals; it does
not judge overall project quality or security.

## Requirements

Use Node.js 24.x or 26.x. These are the maintained Node.js lines targeted by
the project; Vitest 5 requires Node.js 22.12 or newer.

## Install and verify

```sh
npm ci
npm run build
npm test
```

The v0.1.0 package has not been published yet. After release, install the CLI
globally with:

```sh
npm install --global oss-readiness@0.1.0
```

Node.js applications can also import the shared engine and default rules:

```ts
import { repositoryRules, scanRepository } from "oss-readiness";

const report = await scanRepository("/path/to/repository", repositoryRules);
```

## Example commands

```sh
oss-readiness --help
oss-readiness /path/to/repository
oss-readiness /path/to/repository --format json
oss-readiness /path/to/repository --format markdown
```

For a repository with all 11 detected signals, the text output ends with:

```text
11/11 checks passed.
Readiness score: 100/100.
Score scope: documentation and repository maintenance signals only; not a security rating.
```

The score awards each passed rule its documented weight, gives failed or errored
rules zero points, excludes rules marked not applicable, then normalizes the
result to 100. It summarizes repository health and maintenance signals; it is
not a security certification or a measure of overall software quality. An
audit exits `0` with no findings, `1` when findings exist, and `2` when the
repository path or command arguments are invalid.

## Run an audit

Audit the current directory or pass a repository directory:

```sh
npm run audit
npm run audit -- /path/to/repository
```

The CLI prints a readable summary by default. Use `--format json` for the
versioned machine-readable report or `--format markdown` for a shareable report:

```sh
npm run --silent audit -- /path/to/repository --format json
npm run --silent audit -- /path/to/repository --format markdown
```

The `--silent` option keeps npm's own script banner out of structured output.
JSON and Markdown are written to standard output and can be saved by redirecting
the command. The CLI never writes report files into the scanned repository.

## What is checked

The first rules look for:

- Non-empty root-level `README.md`, `LICENSE`, `CONTRIBUTING.md`,
  `CODE_OF_CONDUCT.md`, and `SECURITY.md` files.
- Basic README structure: a title, a section heading, and non-heading text.
- Non-empty GitHub issue and pull request templates in common GitHub locations.
- A non-empty `.yml` or `.yaml` file in `.github/workflows/`.
- Test files, recognized test-runner configuration, or a non-empty
  `package.json` test script (the default npm placeholder is excluded).
- A setup heading together with a common package installation command in the
  README or contribution guide.

These checks are intentionally modest signals. The auditor does not assess
whether prose is accurate, parse workflow or issue-form YAML, validate test
framework configuration, verify that a detected script actually runs tests,
run tests or setup commands, or confirm that a security policy provides an
effective response process. See
[`docs/scoring.md`](docs/scoring.md) for exact rule IDs, scoring weights, and
limitations.

## Reports

Every report uses schema version `1.0.0`. The JSON Schema is published at
[`schemas/audit-report-v1.schema.json`](schemas/audit-report-v1.schema.json).
Reports include repository information, the audit timestamp, tool version,
executed rules, findings, score breakdown, and recommendations. This stable
format is intended to support future interfaces such as a dashboard or a
GitHub Action without changing the analysis engine.

## Architecture

```text
src/
  cli/             command parsing and text, JSON, and Markdown reporters
  core/            safe file access, scanner, scoring, report validation
  rules/           documentation, community, testing, and setup rules
  types/           shared report types and schema version
  cli.ts           executable entry point retained for compatibility
schemas/           versioned JSON report schema
tests/             Vitest unit and CLI integration tests
docs/scoring.md    rule weights and score calculation
```

The CLI calls the same scanner API that future interfaces can call. Rule checks
only inspect directory entries and file content. They never execute scripts,
modify repository files, or send repository content over the network. Symbolic
links within scanned paths are rejected rather than followed. Individual text
reads are limited to 1 MiB, directory listings to 5,000 entries, and test
directory traversal to 500 entries and two nested levels.

## Exit codes

- `0`: no failing findings.
- `1`: the audit completed and found one or more failing findings.
- `2`: invalid command arguments or the selected repository could not be
  accessed.

An audit score summarizes only the listed documentation and maintenance
signals. It is not a security rating or an overall assessment of software
quality. The score calculation and non-applicable behavior are documented in
[`docs/scoring.md`](docs/scoring.md).

## Contributing and security

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for local development steps,
[`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) for community standards, and
[`SECURITY.md`](SECURITY.md) for vulnerability reporting instructions.
