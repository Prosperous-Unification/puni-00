# Task 11.1 bounded abbreviation edit and stable navigation browser acceptance

The original evidence comes from feature commit `82e98f7e8`. Task 11.1 remains open.
The [Chromium case](/apps/wbs/fe-01/e2e/cross-project-refresh.real.spec.ts) edits an abbreviation
in Project settings, checks the canonical value after reload, and verifies that the renamed
dependency label keeps the exact relationship and stable link. Following the link must fetch
the destination plan and focus its Name input.

## Fixture boundary

The case uses the production settings panel, project owner, SQLite backend and gateway with
synthetic authoring authority. Only the root document request is intercepted to mount the
test entry. This desktop case covers a whole-work-item endpoint after reload. Phone editing,
live refresh without reload, conflicts, production root/login and activation remained outside
this run.

## Watched faults

The [mutation harness](evidence/task11-abbrev-navigation/mutations.ts) checks the exact failing
assertion and restores the original source after each run. [Recorded results](evidence/task11-abbrev-navigation/mutations.json).

- Skipping the abbreviation write returned `NAV_OLD` after an accepted PATCH. [Output](evidence/task11-abbrev-navigation/persistence-negative.log)
- Using the abbreviation in the link replaced the stable project UUID. [Output](evidence/task11-abbrev-navigation/stable-link-negative.log)
- Skipping the deep-link focus step left the destination Name input unfocused. [Output](evidence/task11-abbrev-navigation/focus-negative.log)

## Verification

The original run passed eight [real-stack browser cases](evidence/task11-abbrev-navigation/browser-final.log),
six [configured lint and typecheck targets](evidence/task11-abbrev-navigation/configured-checks.log),
and 274 [OpenSpec validations](evidence/task11-abbrev-navigation/openspec-summary.json). The
mutation harness also passed its typecheck. Prettier and the packet's Git diff check passed.
The full frontend, solver, API and conformance suites, build and exact-SHA host gate remained pending.

The original receipt is available through
`git show 646f8bdd:openspec/changes/cross-project-dependencies/verify-task11-abbrev-navigation.md`.
