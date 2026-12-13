# Contributing to OSS Readiness

Thank you for considering a contribution. OSS Readiness is an early-stage
toolkit for checking whether a repository has useful open-source documentation.
Contributions should keep the checks understandable, predictable, and safe to
run against repositories that may contain untrusted files.

## Before you start

For a substantial change, open an issue first to describe the problem and the
approach you have in mind. For a small fix or documentation improvement, you
can open a pull request directly. Please keep each change focused and avoid
including unrelated cleanup.

## Development setup

Use Node.js 24.x or 26.x. From the repository root, install the locked
dependencies:

```sh
npm ci
```

The project is written in TypeScript. Its implementation is under `src/`, and
Vitest tests are under `tests/`.

## Build and verify

Before opening a pull request, run:

```sh
npm run build
npm test
npm run audit
```

Add or update tests for changed behavior. Tests that create repository fixtures
should use temporary directories and clean them up. The auditor must not write
to a repository it scans. When changing path handling, include cases for
missing files, directories, unreadable files, symlinks, and paths containing
spaces where relevant.

The audit checks documentation, common GitHub templates and workflows, test
signals, and setup instructions. It exits with status `1` when it completes
with failing findings and `2` when arguments are invalid or the requested
repository cannot be opened. Checks are intentionally heuristic: they do not
execute repository scripts or validate that documentation or configuration is
correct. See the README and `docs/scoring.md` for the full rule list and score
calculation.

## Pull request checklist

- Explain the user-visible behavior and any trade-offs.
- Keep the implementation small and use the existing TypeScript structure.
- Include tests for new behavior and edge cases.
- Confirm `npm run build` and `npm test` pass, then review all findings from
  `npm run audit` and resolve any that apply.
- Update the README or policies if command behavior or project practices
  change.
- Do not include secrets, private data, or unrelated generated files.

## Security issues

Do not report security vulnerabilities in a public issue or pull request. See
[`SECURITY.md`](SECURITY.md) for the private reporting route and its fallback.

## Community expectations

Participation is covered by the [Code of Conduct](CODE_OF_CONDUCT.md). Please
read it before taking part in issues, reviews, or other project spaces.
