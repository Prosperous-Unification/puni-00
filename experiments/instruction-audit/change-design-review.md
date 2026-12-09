# Active OpenSpec designs

The [file catalogue](change-design-files.tsv.gz) covers 174 top-level active designs, their pinned blobs, schemas, headings and one individually read substantive range per file. Archive records, nested evidence and overlays are outside scope. The [claim ledger](change-design-claims.tsv.gz) joins all 30,086 spans on file ID and half-open byte bounds.

Of 2,716 qualified rows, 44 remain unresolved or contradicted. Another 5,443 describe concrete proposed checks and 21,927 have only a contextual index. A private setup, historical timing, SQL declaration or matching symbol needs independent evidence before it can establish behavior. The status and rationale identify the actual basis of each decision.

## Initial five edits

The [eleven edit ranges](change-design-edits.tsv) save 3,758 bytes across five files. The verifier reconstructs every edited file from its frozen blob and replacement digests, including bytes outside the changes. Dropping a range, changing a replacement or supplying an invalid owner failed verification. Two prior AI-chat and scaffold edits belong to the [fence review](fence-dispositions.tsv).

- **Calendar markers.** The shape takes `markerId`, distinct from the route’s project `id`. The binding accepts one PATCH field. Relaxing that check in the real handler made the mounted SQLite test return 200 instead of 422. The design retains the parameter-name decision, generated identity and ordering rationale. [Shape](../../libs/wbs/domain/contracts/src/http/calendar-marker-shapes.ts) · [Mounted test](../../apps/wbs/be-01/src/controller/calendar-marker.controller.db.test.ts)
- **Website guardrails.** Standalone comments interrupted the literal SQL match. Running the fence and migration in separate databases produced identical schemas. Rollback removed four tables and two indexes. Dropping the open-pause unique index changed introspection. Preview rollout and reasons for the limits remain. [Forward migration](../../libs/website/adapters/store-sqlite/src/migrations/009_guardrails/migration.sql) · [Rollback](../../libs/website/adapters/store-sqlite/src/migrations/009_guardrails/down.sql)
- **Navigator.** The historical v9 reader refused v10. The pinned reader accepts valid v10 and v11. The amendment now identifies its wire generation. All 46 tests passed after a sandbox output failure. [Reader suite](../../apps/twilight-structure/twilight-navigator/cli/src/plan-reference.test.ts)
- **Work-item deadline.** Conversion, folding and solver revalidation remain executable. Weekend interpretation, ancestor precedence, cache identity, rounding and independent revalidation stay in the design. The three suites passed 113 cases. [Design](../../openspec/changes/work-item-deadline/design.md)
- **Platform registry.** The design retains its present authority restriction and points to the identical dated proposal for the detailed limit. [Design](../../openspec/changes/activate-platform-registry/design.md)

OpenSpec accepted all five changes with 37 existing warnings. No remote deployment ran.

## WBS permissions

The base and custom-role designs now point to the shipped grant migration, access port and SQLite queries. The pending project-scope branch and proposed route integration remain explicit. All 22 published evaluation kinds and minimum built-in display levels matched the catalogue. The domain test now checks each kind against an independent exhaustive TypeScript fixture. Changing one organization permission to project scope failed that test. Adding an unclassified permission also failed typechecking at the fixture. The role-by-permission matrix still supplies independent seed expectations. [Domain test](../../libs/wbs/domain/domain/src/access-role.test.ts) · [Original claim dispositions](permission-design-claims.tsv.gz)

With rollback narrowed to route-origin grants, all 20 previous migration tests passed. Three added cases caught the loss of invitation-, creation- and operator-origin grants. After restoring the migration, all 95 domain, store and migration tests passed, including generated list/detail agreement and actual SQLite query plans. [Migration regression](../../apps/wbs/be-01/src/access-grant-migration.db.test.ts)

## Browser test reports

The source-ownership design now links its TypeScript observation and the Conformance authority decoder. The source-ownership CLI accepted an extra emitted field under the previous 19 assertions: it hashed the unexpected field along with the rest of the response. The revised regression assembles the expected response and digest independently. TypeScript also rejects extra fields on the emitted root and case binding. The source ownership, Browser Conformance and Bun report suites passed all 63 tests. [CLI regression](../../apps/twilight-structure/twilight-burokrat/cli/src/evidence/test-sources.test.ts) · [Original claim dispositions](test-source-design-claims.tsv.gz)

## Receipt conversion and step resources

Navigator now calls the shared receipt checker before constructing its step map. The design still described an earlier division of responsibility between Navigator and Burokrat. The step-resource design duplicated the resolver, wire unions and projection behavior. Both now link their executable owners and retain the reasons for validating before map construction and projecting before filtering. The 33 original ranges have individual readings. [Claim decisions](receipt-resource-design-claims.tsv) · [Receipt design](../../openspec/changes/navigator-receipt-plan-consistency/design.md) · [Resource design](../../openspec/changes/read-step-node-resources/design.md)

The ten-design replay includes the subsequently corrected Fast deadline ordering. Replay from the repository root.

```sh
bun experiments/instruction-audit/change-design-verify.mjs
bun test apps/wbs/be-01/src/access-grant-migration.db.test.ts libs/wbs/domain/domain/src/access-role.test.ts libs/wbs/adapters/store-sqlite/src/access-decisions.db.test.ts --timeout=60000
bun test --preload ./tools/test/scratch/preload.ts ./apps/twilight-structure/twilight-navigator/cli/src/plan-reference.test.ts --timeout=20000
bun test --preload ./tools/test/scratch/preload.ts ./libs/website/adapters/store-sqlite/src/store.test.ts -t '009_guardrails|second open inference pause' --timeout=20000
bun test ./libs/wbs/domain/domain/src/workday.test.ts ./libs/wbs/domain/domain/src/leaf-constraints.test.ts ./libs/wbs/domain/contracts/solver/src/revalidate-solver-result.test.ts --timeout=10000
```
