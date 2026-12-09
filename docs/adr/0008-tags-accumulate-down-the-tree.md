# Tags accumulate down the tree; teams and services still override

**Status:** accepted, 2026-08-29. This supersedes the tag half of the 2026-08-13
inheritance decision. The decision still applies to teams and services.

When Dany added `Ready` to a child of a `Risk` and `Review` parent, both
inherited tags disappeared. The implementation followed the rule then in force.
That rule fits a team assignment or a service selection, where the child can
make its own choice. Risk describes the work beneath the parent too. Adding a
classification to the child should preserve every classification still in force
above it. Each tag therefore keeps its own stating row. [Inheritance rules by dimension](0009-a-work-item-type-does-not-inherit-at-all.md)

## Considered options

Showing inherited tags only as decorations would let the cell say `Risk` while
the filter and export denied it. An explicit per-tag unset would add a second
place to remove the same classification. A configurable walk shared with teams
would couple a descriptive label to a rule that allocates capacity. The domain
keeps the walks separate. [Effective tags](../../libs/wbs/domain/domain/src/effective-tag.ts)
and [inheritance cases](../../libs/wbs/domain/domain/src/effective-tag.test.ts)

## Migration evidence

The migration corpora compare the tags each captured row **stated**. Substituting
effective tags would turn an inheritance change into an apparent replay
regression. Exercise inheritance in the domain cases and replay fidelity in the
[capacity corpus](../../apps/wbs/be-01/src/service/capacity-migration-identity.db.test.ts)
and [priority corpus](../../apps/wbs/be-01/src/service/priority-band-identity.db.test.ts).
