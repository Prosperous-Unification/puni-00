## Decisions

Each boundary supplies the secrets it owns. A reporting failure can itself contain protected data, so its public explanation is fixed. The boundary assigns a local reference to distinguish losses without inspecting the caught value again.

The [reporting policy](/libs/shared/domain/failures/src/report-failure.ts) owns inspection limits, the diagnostic byte budget and redaction. The [acceptance tests](/libs/shared/domain/failures/src/report-failure.test.ts) exercise the two report schemas, property-name matching, correlation and failure handling. The [delivery record](tasks.md) identifies the application boundaries and their Chromium checks.

## Open question

Which future boundary needs another sensitive key in the shared policy?
