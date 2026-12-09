# Select the personal phase's delivery controls and quality evidence

Parent: [Structure Twilight for personal use and future customers](../map.md)

Labels: wayfinder:grilling

Type: grilling

Mode: HITL

Status: resolved

Assignee: Dany

Blocked by: 01, 02, 03

## Question

Which controls must Dany be able to change in the complete request-to-production loop,
which quality obligations remain fixed, and what evidence will show the effect
of those choices on accepted outcomes, elapsed time and cost?

Use the [accepted complete loop](01-personal-delivery-acceptance.md) and research findings to distinguish required controls
from later breadth. Address model/runtime selection, parallelism, review and test
choices, intervention, spending and visibility as parallel decision dimensions.
Cover development acceptance and production release as well as agent execution;
retain the existing explicit human command for production.
Do not treat more activity or a configurable setting as evidence of quality.

Sources: [delivery profiles and outcomes](../../../openspec/changes/twilight-control-plane/design.md#levers-ledger-and-outcomes),
[product controls](../../../docs/twilight-structure/product-experience.md#all-supported-settings-are-visible-scoped-and-versioned).

## Comments

2026-09-08 — Dany specified the required personal delivery practices, recorded
in TS-32–35 of the [requirement catalog](../../../docs/twilight-structure/spec.md):

- Exhaustive Given/When/Then scenarios in OpenSpec.
- Layered automated tests, with most coverage in stateless unit tests, then API
  tests against a real database, then Playwright tests.
- Manual test scenarios executed through cloud-browser use, including scheduled
  sweeps of the running shared development environment.
- Frequent commits, merges to main and dev deployments so actual progress is
  observable on shared dev.
- Passing automated-test reports and passing manual-test reports as evidence.

These are confirmed obligations. Existing model, review, concurrency and budget
controls remain specified; this answer does not remove them. Test reports retain
the existing scenario/source/environment attribution and missing-evidence rules.

At this point the gate decision was pending: allow each checked increment onto main/dev
after automated tests, then require manual acceptance before production; or
require manual acceptance before every merge as well. The agent recommends the
former to support frequent shared-dev updates. Dany subsequently accepted it;
the resolution is recorded below. No sweep interval was selected.

The existing [publication contract](../../../openspec/changes/twilight-control-plane/specs/twilight/control-plane/spec.md#requirement-integration-is-an-independently-scalable-execution-service)
waits for candidate acceptance, including applicable cloud checks, before shared
source publication. If manual sweeps follow main/dev publication, the design must
distinguish the automated merge gate from manual acceptance of the deployed
candidate. Reconcile that ordering in the owning design, delta spec and execution
profile rather than leaving contradictory instructions for an implementer.

## Answer

**Gate placement superseded by the later staging requirement:**
[Define branch dev environments and staging before merge](07-staging-and-branch-devs.md).
The scenario, layered-test, reporting and scheduled-sweep requirements below
remain in force; automated checks alone no longer suffice for merging to main.

2026-09-08 — Dany accepted the recommended gate placement.

The accepted testing and evidence obligations are recorded in [TS-32 through TS-35](../../../docs/twilight-structure/spec.md#ts-32). The initial ordering allowed automated checks to admit a main/dev increment and ran manual sweeps after publication. The [subsequent staging decision](07-staging-and-branch-devs.md#answer) moved final automated and manual acceptance before the main merge. Candidate-specific evidence and the [explicit production command](../../../docs/twilight-structure/spec.md#ts-12) apply to release. No sweep interval was selected here. [Phase allocation](05-product-phase-boundaries.md#answer)
