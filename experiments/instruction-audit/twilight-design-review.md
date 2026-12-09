# Twilight Burokrat and fleet designs

The ledger covers every baseline span of both September designs. The two files had 333 initially unresolved spans. Review resolved 318 of them. Two additional propositions which the initial inventory called mechanically testable lack sufficient historical support, bringing the full-file unresolved count to 17. Each row retains its original file ID, half-open UTF-8 byte range and line range, followed by disposition, status, baseline source locations and rationale. [Claims and evidence](twilight-design-claims.tsv)

| Pinned design  | Scope            |   R |   M |   J |   X |   U | Total |
| -------------- | ---------------- | --: | --: | --: | --: | --: | ----: |
| Fleet, ID 3137 | All              |  32 |  90 |  39 |  34 |   6 |   201 |
| Rules, ID 3139 | All              |  45 |  89 |  25 |  47 |  11 |   217 |
| Both           | All              |  77 | 179 |  64 |  81 |  17 |   418 |
| Both           | Initially U only |  55 | 164 |  61 |  38 |  15 |   333 |

R identifies a scoped restatement of an inspected source, contract or executable check. M records an obligation amenable to a check, including the extent of any implementation. J denotes a human choice. X covers structure, provenance or examples that add no independent claim. U carries the precise historical or evidentiary limit. Fleets and cloud provider states were not observed. An active contract, test or manifest establishes neither operational authority nor a completed release.

## Fleet and delivery

The package and fleet OpenSpec designs cite this file as their contract. The release ordering, rollback authorities, immutable identities, storage fencing, and separation of functional rehearsals from physical failure evidence remain here. Only the two obsolete package locations and a repeated recovery/drain instruction were edited. The earlier-draft correction now points to F5, which retains the gateway’s ownership of WebSocket draining and the release coordinator’s ownership of journaled recovery. The live gateway exposes its connection count and the release model has a distinct gateway drain phase. [Package design](../../openspec/changes/twilight-burokrat-package/design.md) · [Fleet design](../../openspec/changes/k3s-fleet/design.md) · [Gateway](../../apps/wbs/gw-01/src/app.ts) · [Release phases](../../tools/tool-deploy/src/k8s/release.ts)

Three historical observations about distribution and host-specific setup have no identified September source tree in the design. Two written package paths are superseded by the concrete manifest and consumer subtree. The provider-specific assertion about cloud Volume backups and snapshots was left unresolved. No provider API or pinned capability check was run. [Package manifest](../../apps/twilight-structure/twilight-burokrat/cli/package.json) · [Consumer templates](../../apps/twilight-structure/twilight-burokrat/consumer/README.md)

## Rules and certification

The shipped Verdict has separate findings and unevaluated inputs and always carries `certifies: false`. A permitted diagnostic result is insufficient to authorize admission. The edit replaces the incomplete sample TypeScript API with the actual type, dates the command proposal and distinguishes its original certification intent from the implemented whole-tree check. The table's proposed module, coverage and report commands remain useful as design history. The service-taxonomy and test-axes tasks refer to slices of this design. Their headings and the delivery-slice table remain. [Rule contract](../../apps/twilight-structure/twilight-burokrat/cli/src/rules/rule.ts) · [Production check](../../apps/twilight-structure/twilight-burokrat/cli/src/rules/check.ts) · [Service taxonomy tasks](../../openspec/changes/service-taxonomy/tasks.md) · [Test axes tasks](../../openspec/changes/test-axes/tasks.md)

The four concrete template registrations and the purity restrictions on the Dash judge facade support narrower claims than the proposal’s universal template and tool coverage. The baseline already implements active OpenSpec selection. Several B0-era statements have no identified B0 tree for independently verifying old CLI counts, untyped failures, or which adapters once produced debt. The two additional U decisions cover a fragment of the historical untyped-adapter assertion and a claim that the loader refused all ratchet policies. The pinned loader explicitly supports a ratchet with adopted-set authority. [Registered templates](../../apps/twilight-structure/twilight-burokrat/cli/src/templates/registry.ts) · [Judge facade](../../apps/twilight-structure/twilight-burokrat/cli/src/judge-facade.ts) · [Selector](../../apps/twilight-structure/twilight-burokrat/cli/src/rules/active-spec-selector.ts) · [Policy loader](../../apps/twilight-structure/twilight-burokrat/cli/src/rules/rule-policy.ts)

## Verification

The immutable tree is `646f8bdd175eeb6d70ae7931bf122c8c55404ec1`. The two file blobs are `595d705c543cd97863d5337ba779e3bee9ba7776` and `79eb0848431f47b393bc776573f6158f3908fd4e`. Checked all 418 byte identities and line ranges against that tree and resolved every cited source line. Eleven local file link occurrences and the new in-document heading reference resolved. Both design edits passed Prettier. A clean clone containing just the two design edits printed `Verified current documents and indexes`. The family also passed the audit’s collective inventory verifier. [Inventory verifier](verify-inventory.mjs)

Bun 1.4.4 passed 118 tests with 516 assertions in the fleet plan/apply, release storage fence, template, and judge facade suites. Another 50 release/journal tests passed with 75 assertions. Fixtures exercise positive plan completion, refused stale identity, a lost lease, writable storage consumers, missing durable drain evidence, structured template violations and prohibited facade dependencies. These were local verifications with controlled inputs. No registry release, provider call, cluster execution, restore rehearsal or release gate ran.

```sh
TOOL_WIKI_TRUSTED_NODE_MODULES="$PWD/node_modules" bun test \
  --preload ./tools/test/scratch/preload.ts --timeout=60000 \
  tools/tool-fleet/src/plan.test.ts tools/tool-fleet/src/apply.test.ts \
  tools/tool-deploy/src/k8s/storage-fence.test.ts \
  apps/twilight-structure/twilight-burokrat/cli/src/templates/templates.test.ts \
  apps/twilight-structure/twilight-burokrat/cli/src/judge-facade.test.ts
bun test --preload ./tools/test/scratch/preload.ts --timeout=60000 \
  tools/tool-deploy/src/k8s/release.test.ts tools/tool-deploy/src/k8s/journal.test.ts
```
