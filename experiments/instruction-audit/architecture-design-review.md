# Code organization design

File 3138 has 347 spans. The two ledgers cover the initially U rows and the previously classified rows, respectively. All 23 unresolved readings concern unsupported or contradicted claims. The rollout plan has separate evidence. [Initial U readings](architecture-design-claims.tsv) · [Additional readings](architecture-design-additional.tsv)

## What the checks cover

- K2–K6 inspect imports and re-exports. A fixture detects a repository behind a barrel, and K6 distinguishes same-module from cross-module imports. The repository sets these checks to observe. Imports cannot establish that a sibling published the intended event. Observe mode can still refuse missing required inputs. [Direction rules](../../apps/twilight-structure/twilight-burokrat/cli/src/rules/direction.ts) · [Repository policy](../../docs/code-organization/rule-policy.json)
- Devsync and template validation check that capability and term fields exist. The semantic owner chooses their meaning. WBS’s transaction fixture exercises its imported APIs. Universal transaction ownership and a unique resource owner per table remain unproven. [Transaction fixture](../../libs/wbs/application/core/src/module/transaction-boundary.types.test.ts)
- Declared suite membership precedes suffixes, so a Conformance file can end in `.db.test.ts`. OpenSpec accepted bracketed scenario titles. The discarded comment alternative has no passing probe. [Classification cases](../../libs/shared/domain/test-levels/src/index.test.ts) · [Rollout receipt](../../openspec/changes/test-axes/verify.md)
- The production-negative policy and wiki template prohibition restate written owners (R). Confirming backend classification against callers needs judgment (J). F7 enforces a maximum size, while the design proposed monotonic shrinkage (M). Historical counts, timings, work-packet cost and frontend inventory lack measurement receipts. [F7 implementation](../../apps/twilight-structure/twilight-burokrat/cli/src/rules/size-ratchet.ts)

## Design edits and consumers

The design lost repeated direction rows, backend rules, root proof guidance and the settled comment alternative. K2–K6 now link to the import-matrix heading. The registry and its CLI test own the classified-service edges. The design retains runtime and library restrictions, the K3 trade-off and the cross-module event obligation. Four WBS comments cite the K6 background without parsing its rows. [Delegating contract](../../openspec/changes/service-taxonomy/specs/service-taxonomy/spec.md) · [Edited design](../../docs/superpowers/specs/2026-09-19-code-organization-design.md)

## Service taxonomy

A committed fixture exercises 40 import edges: four service kinds and a composition root each import four kinds locally and four from a second module. Its five CLI verdicts cover the K2–K6 direction rules. Allowing repositories to import features removed two expected findings. Forbidding local same-kind edges added four. Both changes failed the test. The native OpenSpec change retains all 45 named scenarios. The graph cannot determine whether an allowed repository file is a port, whether a frontend contracts import is type-only, or whether a published event delivered work. Those distinctions remain in the design. [Executable matrix](../../apps/twilight-structure/twilight-burokrat/cli/src/rules/rules.test.ts) · [246 original passages and their evidence](service-taxonomy-claims.tsv.gz)

The WBS inventory accepted a resource owner that occurred only in a glossary example and an alias list. The typed policy reader now requires a feature capability, resource term or support disposition according to the entry’s kind. It resolves resource terms through the documentation checker’s glossary parser. CI rejects an unknown term with the service path and term, and accepts a declaration whose capitalization differs. The feature capability check requires a name. Cross-repository ownership, reviewer decisions and the proposed touched-file ratchet have separate entries in the ledger. [Policy reader](../../tools/tool-devsync/src/service-kinds.ts) · [Regression](../../tools/tool-devsync/src/service-kinds.test.ts)

## Replay

```sh
bun experiments/instruction-audit/verify-architecture-design.mjs
TOOL_WIKI_TRUSTED_NODE_MODULES="$PWD/node_modules" bun test \
  --preload ./tools/test/scratch/preload.ts --timeout=60000 \
  apps/twilight-structure/twilight-burokrat/cli/src/rules/rules.test.ts \
  apps/twilight-structure/twilight-burokrat/cli/src/rules/kind-inventory.test.ts \
  apps/twilight-structure/twilight-burokrat/cli/src/rules/scenarios.test.ts \
  libs/shared/domain/test-levels/src/index.test.ts
```

The verifier checks pinned identities and nonblank owner lines. Dropping, swapping or moving rows between partitions or citing an absent line failed it. Its success cannot validate a semantic interpretation. The fixtures passed 135 tests once the Nx dependency directory and writable subprocess output were available. OpenSpec accepted service-taxonomy and test-axes with one and 35 warnings. Strict mode failed on them. The document checker required a clean isolated checkout. No release gate ran.
