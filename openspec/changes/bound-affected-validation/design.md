## Decisions

Use the existing target-specific Nx smoke selector. Store priority and smoke
independently in target metadata so a priority change cannot add or remove a
test from the smoke run. The default working-tree commands include uncommitted
changes. The final command uses canonical project test targets.

Resolve the pinned host comparison in the launcher checkout and import the
baseline into the admitted tree if needed. Refuse shallow, missing, ambiguous,
or empty committed comparisons and candidates that still have the old gate.
Scope the additional host checks to affected projects. Preserve the independent
CI partitions for Remote model tests and release evidence.
