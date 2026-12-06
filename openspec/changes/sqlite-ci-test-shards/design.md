## Execution

The immutable CI plan still assigns `wbs-store-sqlite` to its existing heavy project partition. Gate mode expands that one project into three matrix entries on both the affected and full paths. Every entry uses a distinct runtime partition and attempt-qualified artifact name. The first owns the project-wide checks. The gate reducer independently checks the physical SQLite names against full or affected project selection, then requires the entire selected matrix to succeed. A successful rerun can reuse earlier successful siblings from the same run and immutable checkout. Each artifact records its physical leaf and attempt.

The fixed Nx targets belong to the existing CI orchestration project, `tool-git-hooks`. Their declared inputs cover the SQLite project's own files and the production inputs of its transitive workspace dependencies. A project-graph check verifies that closure. These targets run from the same project root, with the same Bun version, coverage reporter, timeout, environment and external inputs as the canonical target. Bun discovers the test files and assigns whole files to `--shard=1/3`, `2/3` or `3/3`. All cached and uncached samples in the paired working-plan benchmark stay together. Public release-level selection and reporting retain their own targets.

## Timing evidence

`ci-test-timings.json` uses Bun's version 1 duration format. Its source records the completed hosted main revision, run, attempt, job, artifact, Bun version and SHA-256 of the extracted log. From the repository root, regenerate it using `bun run tools/tool-git-hooks/src/hooks/import-sqlite-ci-timings.ts nx-gate.log HEAD_SHA RUN_ID JOB_ID ARTIFACT_ID ATTEMPT`. Supply the log from that job's successful heavy SQLite artifact on the stated attempt. Compare the output with the versioned profile.

The importer checks the completed phase, exact checkout, reported case count, pass count and file headings against the tree at that revision. It sums printed case milliseconds within each file and rounds the sum once. Cases without printed durations contribute zero. Type-only files still belong to the inventory.

Each leaf gives Bun a temporary copy of the same baseline. `--update-timings` replaces that copy with durations of files actually run on the selected leaf. The log reports those paths after success. Its fresh LCOV and timings are available in the leaf's own coverage directory. Bun still discovers new files when there is no old weight, and a removed file in the baseline cannot select an absent file.
