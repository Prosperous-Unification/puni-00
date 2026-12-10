# Historical planning artifacts

Published copies prepared for WBS 080.18 under the 2026-09-21 decision to make
both artifacts public after a full content review. Reviewed for privacy and
fidelity against the private originals on 2026-10-11 (Fable 5.1); the review
record is in the puni-plan repository, `batch-10/lanes/public-artifacts-080-18.md`.
These files do not describe the current product contract.

- [August manual UI testing plan](2026-08-11-manual-ui-testing-plan.md): the
  original 49 cases, execution notes and dated corrections. The source basename
  was `wbs-manual-tests-2026-08-11.md`.
- [Economics calculator](../../twilight-structure/research/unit-economics/factory-unit-economics.html):
  the 2026-09-08 standalone HTML; its status is described in the
  [unit economics note](../../twilight-structure/research/unit-economics/README.md).

Sanitization replaces personal names with operator/product-owner references and
synthetic person-a/person-b/person-c labels, replaces the private scratch-project
prefix with `ui probe`, removes the local checkout path, and replaces historical
authentication-location instructions with an authorized test-instance procedure.
No original account, customer records, credentials, screenshots or local source
paths are included.

The [documentation tests](../../../tools/tool-devsync/src/wbs-survey-evidence.test.ts)
check the 49 case titles in order, the generated workday reference and the archived
calculator script bytes.

Publication evidence:

- Chromium 153.0.8010.12: 22 comparisons of original and published outputs passed
  (defaults, all 15 serving scenarios, and six slider changes), with external
  requests blocked. Default medium-feature p50 displays `$15.53`.
- The August suite was archived without a rerun. The current [column resize tests](../../../apps/wbs/fe-01/e2e/layout.spec.ts) measure the Name column during a drag and after release.
