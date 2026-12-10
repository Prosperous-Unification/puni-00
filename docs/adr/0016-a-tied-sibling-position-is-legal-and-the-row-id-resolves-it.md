---
status: proposed
---

# A tied sibling position is legal, and the row id resolves it

Two concurrent appends can choose the same sibling position. Accept both writes and resolve equal positions by ascending work-item ID. The ID gives a stable order even when it has no business meaning.

Repairing stored positions leaves the next concurrent append exposed to the same collision. A unique constraint would refuse a valid drag made while a colleague is editing. Serializing appends under a lock would change the write contract. An explicit arrange operation can respace a group when its author wants to change the order.

Adopting the ID tie-break can move the scheduled dates of existing tied siblings once. Measure affected projects and announce any movement before deploying. The original rollout recorded its population check in the [verification report](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/work-item-read-order/verify.md).

The project read orders rows and the domain comparator orders siblings even for callers that supply their own rows. The repository tests exercise tied and distinct placements with both insertion orders. [SQLite tests](../../libs/wbs/adapters/store-sqlite/src/work-item.db.test.ts) · [Domain comparator](../../libs/wbs/domain/domain/src/tree-order.ts)
