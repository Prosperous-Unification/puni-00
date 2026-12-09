# A work item type does not inherit at all

**Status:** accepted, 2026-08-30. Dany requested several types per row on
2026-08-29. He was not asked about inheritance. The decision below was the
author's reading of that request.

| Dimension     | What a child can say                        | Reason                                             |
| ------------- | ------------------------------------------- | -------------------------------------------------- |
| Team, service | Replace the ancestor's set                  | A child can change who delivers its work.          |
| Tag           | Add to the classifications above it         | A child of risky work remains within that risk.    |
| Type          | State its own types, including an empty set | A Story under an Epic is a different kind of work. |

Union would make the Story both an Epic and a Story. Override would make every
unset child another Epic. Giving each type an inheritance flag would make a
user's vocabulary decide behavior. A single-valued column would lose the
explicitly requested ability to classify one row several ways. [Why tags accumulate](0008-tags-accumulate-down-the-tree.md)

Storing only stated types keeps the uncertain choice reversible. An inheritance
walk could later read the same tables; removing inheritance after planners had
come to depend on it would change the meaning of their existing plans. The
store and the browser exercise the chosen behavior. [Persistence cases](../../libs/wbs/adapters/store-sqlite/src/work-item-type.db.test.ts)
and [Type cell scenarios](../../apps/wbs/fe-01/e2e/types-cell.spec.ts)
