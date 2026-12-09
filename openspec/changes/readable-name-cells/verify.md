# Readable Name cells

## Local verification

Two Chromium cases passed on the restored stylesheet on December 9, 2026. The title case used a 900px viewport and verified the Name column was at most 240px wide. It measured the wrapped bold text at rest, then checked the focused textarea’s content edge and right inset against the notes marker. The completion case checked the number’s strike and muted ink, the rendered title’s decoration, color and bold weight, and the committed fact end. [Name geometry](/apps/wbs/fe-01/e2e/name-markdown.spec.ts) · [Completion](/apps/wbs/fe-01/e2e/status.spec.ts)

| Injected CSS fault                   | Chromium observation                                                              |
| ------------------------------------ | --------------------------------------------------------------------------------- |
| Remove only the rendered title inset | Text reached x=511.92 while the marker began at x=500.23 in the default viewport. |
| Remove only the editor inset         | The editor reported 2px while the rendered title retained 24px.                   |
| Give the done title the muted color  | Title ink changed while its font weight stayed 700.                               |
| Make the number transparent          | Its strike remained, but its color differed from the resolved muted foreground.   |

The original alignment test passed both inset faults. The mounted cell and column checks also verified the menu position and the actions offered to unknown and in-progress leaves. [Columns](/apps/wbs/fe-01/src/components/wbs/plan-layout.test.tsx) · [Status and dates](/apps/wbs/fe-01/src/components/wbs/plan-cells.test.tsx)

## Outstanding

## Delta spec sync

| Capability   | Status     | Note                                                                                                        |
| ------------ | ---------- | ----------------------------------------------------------------------------------------------------------- |
| `wbs-domain` | Needs sync | The main spec reflects the DONE-status wording; the new marker-clearance requirement remains in this delta. |

## Failure proofs

No safety check was added or changed. No fault-injection proof was run. The marker-clearance
and number-only strike behavior remain unverified in a browser.

## Gate output

`bunx nx format:check --all`, `bunx nx run-many -t test lint typecheck build`, and
`bin/h2puni-gate.sh <sha>` were not run. No CI result is available for this worktree yet.

## Implementation signal

The UI branch is `fix/name-cell-reading`. Record CI results and browser evidence before
treating this change as verified or archiving it. The PR records the commit SHA.

## Decision

**Unverified.** Code review found the scoped padding and number-only strike coherent; this is
not a browser visual proof. Commit and PR may proceed for review, with verification pending.

## Historical DONE-row synchronization

The DONE-row wording was synchronized into the canonical WBS specification by
[13e3c45c5421c538cf20bdbd8b2583ba50a6e01a](https://github.com/Prosperous-Unification/puni-00/commit/13e3c45c5421c538cf20bdbd8b2583ba50a6e01a).
The original overlay lives in blob `288be85df48e8c9eef9122462be67b4007045c25`. Its requirement
and all three complete scenario bodies match the canonical fragment at that commit
(blob `6b991c3ff59991ef90833192a59fde9741926c5b`) and at local
`e8c01f99401d2a5e15ee4c9e7380efb6aefc2420` (blob `a1f8509e16bd8d2c24970790c76afabc6ae7f24b`).
The active `status-at-a-glance` overlay owns the later Done-row wording and retains all
three scenario titles. This change keeps the independent Name-cell marker requirement and its
two scenarios active. The four original tasks and the existing verification gaps remain open.

The retired operation below records the historical wording, including the older status choices.

```text
## MODIFIED Requirements

### Requirement: The table shows Status, Fact start and Fact end, and marks a done row

The table SHALL offer three columns — `Status`, `Fact start`, `Fact end` — hidden by default
and offered in the Columns control in table order after `Deadline`. The Status cell SHALL show
the row's status in words and offer `Unknown` and `Done` to choose, on a parent as on a leaf;
`In progress` SHALL be shown but not offered. The two fact cells SHALL be date cells with the
deadline cell's rest and edit states. A row whose status is `done` SHALL carry `data-row-done`,
and its number SHALL read struck through. DONE status SHALL add no strike or muted ink to its
name, which retains its own Markdown formatting, on every stripe and under every row light.

#### Scenario: the Columns control offers the three in order

- **GIVEN** the Columns control open on a two-step plan
- **WHEN** its entries are read
- **THEN** `Status`, `Fact start`, `Fact end` follow `Deadline` in that order, and none of the
  three is on screen until chosen

#### Scenario: choosing Done marks the row and fills the fact end

- **GIVEN** a leaf reading `Unknown` with the three columns shown
- **WHEN** `Done` is chosen in its Status cell
- **THEN** the row reads `Done`, its number is struck through, DONE status adds no strike to its
  name, and its Fact end cell reads today

#### Scenario: a partly done row reads In progress and can still be finished

- **GIVEN** a leaf whose `Dev` says `done` and whose `QA` says nothing
- **WHEN** its Status cell is read and then opened
- **THEN** it reads `In progress`, and the list offers `Unknown` and `Done` only
```
