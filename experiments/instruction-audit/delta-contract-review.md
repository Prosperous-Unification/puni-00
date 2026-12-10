# Active delta specifications

The pinned Git tree has 466 active change deltas and 20 live contracts. The original inventory marked 454 deltas and the live contracts as behavior specifications. Its one-directory capability pattern left another 12 Twilight deltas in the change-document group. Those files contain 2,330 spans, including 652 initially unresolved spans. The follow-up uses the full path below each active change’s own `specs/` directory and preserves all original IDs, byte ranges and role labels. Archive paths and copies under evidence directories fall outside this discovery rule. [Path rule](delta-path.mjs) · [Delta claims](delta-contract-claims.tsv.gz) · [Live-contract review](live-contract-claims.tsv) · Native publication receipts ([baseline](delta-publication-baseline.jsonl.gz), [candidate](delta-publication-candidate.jsonl.gz))

Of the 466 active deltas, 242 contained at least one initially unresolved span. This ledger covers all 2,548 such spans. The other 224 files had none.

| Disposition | Spans | Interpretation                                                                                             |
| ----------- | ----: | ---------------------------------------------------------------------------------------------------------- |
| M           | 2,279 | The named operation, scenario or result admits a mechanical check.                                         |
| R           |    23 | An inspected baseline implementation, configuration or concrete test establishes the statement.            |
| J           |    68 | A product or engineering decision, or a mixed judgment and mechanical claim, needs a responsible reviewer. |
| X           |   154 | Fixture input, heading, provenance, scope qualification or navigation.                                     |
| U           |    24 | Twenty-one assertions lack sufficient evidence. Three conflict with the baseline implementation.           |

The 24 unresolved spans occur in 14 files. They include historical browser measurements, a specific held run, prior draft outcomes and assertions about capabilities absent everywhere. In the nested K3s delta, the design selects direct Jobs for the first provisioner. That source does not settle whether the provisioner was implemented and accepted. Other retained owners include the scheduler’s selection loop and the calendar helper’s exact formula. [Worker-pool decision](../../docs/adr/0028-k3s-schedules-the-expandable-worker-pool.md) · [Scheduler source](../../libs/wbs/domain/domain/src/schedule.ts) · [Calendar helper](../../libs/wbs/domain/domain/src/workday.ts)

Each ledger row records its original file ID, half-open byte range, inclusive lines, enclosing requirement and scenario when present, disposition and rationale. There are 2,510 rows under a requirement and 586 under a scenario. Some headings themselves assert behavior. Twenty-nine spans have a unique byte-identical counterpart in the same capability’s live spec. The original missing-row control failed on `5468:234-315`. After correcting path discovery, the old ledger failed on the first missing nested range, `8622:239-332`. Both controls used the inventory verifier. [Inspector](inspect-claims.mjs) · [Inventory verifier](verify-inventory.mjs)

The mechanical dispositions comprise 1,967 proposed oracles and 312 related source or test pointers. Overall, 950 records name a source owner. The 652 nested records classify 594 as M, 10 as R, 27 as J, 20 as X and one as U. They cover five change packages. Owners include the Burokrat binding CLI tests, Dash execution and recovery contracts, WBS request and receipt codecs, the proposed control-plane architecture and milestone tasks, and the pilot’s schema and workflow generator. A plan or design locator identifies who owns proposed behavior. A related test can cover only part of a broader obligation. The K3s claim and the three recorded contradictions remain visible by original byte range. [Binding CLI test](../../apps/twilight-structure/twilight-burokrat/cli/src/workflow-binding.test.ts) · [Control-plane milestones](../../openspec/changes/twilight-control-plane/tasks.md) · [Workflow generator tests](../../tools/tool-workflows/src/workflows.test.ts)

The three contradicted assertions described marker HTTP refusals using a count and dispatch path from the general backend helper. At the pinned commit, the mounted marker route already used its own typed mapping. Its parser returns 422 for malformed and contrast failures. Its state mapping returns 403, 404 or 409 and distinguishes absent markers from absent projects in the optional field. The active delta now links to the owning route and retains its observable response table. [Active marker delta](../../openspec/changes/gantt-calendar-markers/specs/wbs-domain/spec.md) · [Marker route mapping](../../libs/wbs/application/core/src/http/calendar-marker.routes.ts)

The baseline and edited OpenSpec validators both returned valid with the same ten long-requirement warnings. The mounted Elysia, SQLite controller and core route suites passed 36 tests with 262 assertions. These checks apply to the marker correction. Other delta rows record static review.

```sh
bun experiments/instruction-audit/inspect-claims.mjs openspec/changes/gantt-calendar-markers/specs/wbs-domain/spec.md
bun experiments/instruction-audit/verify-inventory.mjs
bun node_modules/@fission-ai/openspec/bin/openspec.js validate gantt-calendar-markers --json
bun test apps/wbs/be-01/src/http/elysia/calendar-marker.test.ts apps/wbs/be-01/src/controller/calendar-marker.controller.db.test.ts libs/wbs/application/core/src/http/calendar-marker.routes.test.ts --timeout=10000
```
