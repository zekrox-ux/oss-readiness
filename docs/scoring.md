# Readiness score

The score measures only the repository documentation and maintenance signals
listed below. It is not a measure of software quality, project health, or
overall security. The auditor checks presence and simple structural signals; it
does not judge whether documentation is accurate or complete.

## Calculation

Each applicable rule has a fixed weight. A passing rule earns its full weight.
A failed or errored rule earns zero; the category breakdown keeps their counts
separate. A `not_applicable` rule is excluded from both earned and available
points. The overall score is:

```text
round(100 × points earned ÷ points available)
```

If no rules are applicable, the score is `null` (“not scored”), not zero or
100. Category scores use the same formula. Severity describes the finding’s
priority; it does not change its weight.

The JSON report identifies its scope as
`documentation-and-maintenance-signals-only`. This score is not a measure of
overall software security.

## Rules and weights

| Rule ID | Signal checked | Weight |
| --- | --- | ---: |
| `docs.readme.present` | Root `README.md` is a non-empty regular file | 10 |
| `docs.readme.structure` | README has a top-level heading, a section heading, and non-heading text | 5 |
| `docs.license.present` | Root `LICENSE` is a non-empty regular file | 10 |
| `docs.contributing.present` | Root `CONTRIBUTING.md` is a non-empty regular file | 10 |
| `docs.code-of-conduct.present` | Root `CODE_OF_CONDUCT.md` is a non-empty regular file | 10 |
| `docs.security.present` | Root `SECURITY.md` is a non-empty regular file | 10 |
| `community.issue-templates.present` | A non-empty Markdown/YAML issue template exists in a recognized GitHub location | 5 |
| `community.pull-request-template.present` | A non-empty pull request template exists in a recognized GitHub location | 5 |
| `automation.github-actions.workflow-present` | A non-empty `.yml`/`.yaml` file exists in `.github/workflows/` | 10 |
| `testing.configuration.detected` | A test file, test directory file, recognized runner config, or npm test script is detected | 10 |
| `development.setup-instructions.detected` | A setup heading and install command appear in README or CONTRIBUTING | 10 |

The maximum is 95 points. The README structure rule is not applicable when the
README is missing, empty, unreadable, or a symlink. The setup rule is not
applicable when neither README nor CONTRIBUTING contains readable non-empty
content. This prevents a missing file from losing points a second time through
a deeper content rule.

The auditor does not run test commands, parse workflow YAML, validate issue
form schemas, verify that setup commands succeed, or assess whether any text is
correct. Those checks need separate tools and, in some cases, project-specific
context.
