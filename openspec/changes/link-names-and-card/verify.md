# verify — link-names-and-card

Every row of the failure-proof table names the injected fault and the output that was
**watched**, never the output expected. Two of the rows below record a proof that was
first written from an expectation and was **wrong**; both are corrected here and in
`AGENTS.md`.

Run on this Mac (darwin 25.5.0, bun 1.4.2). `bin/h2puni-gate.sh` is h2puni's and exits
127 here, so the gate is CI's own commands run one at a time.

## Commands

| Command                                                        | Result                         |
| -------------------------------------------------------------- | ------------------------------ |
| `nx format:check --all`                                        | clean                          |
| `nx run-many -t lint`                                          | 25 projects, 0 problems        |
| `nx run-many -t typecheck`                                     | 25 projects green              |
| `nx run-many -t build`                                         | 12 projects green              |
| `openspec validate --all --json`                               | 64 items, 64 passed            |
| `nx run-many -t test`                                          | 22/26 green; see below         |
| `CI=1 E2E_PORT_SHIFT=500 playwright test … external-refs`      | 12 passed (38.4s)              |
| `CI=1 E2E_PORT_SHIFT=500 playwright test` (whole browser gate) | 320 passed, 37 skipped, exit 0 |

`E2E_PORT_SHIFT=500` and `CI=1` throughout, which is `bun run e2e:beside-dev`: the
committed Playwright config sets `reuseExistingServer: !isCi`, so a bare `bun run e2e`
would measure whatever holds 3100/3200/4200 — the landmine in `LLM_README.md`, and there
was a `bun run dev` on those ports for this whole session.

## Failure proofs

[Recorded fault injections (20)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/link-names-and-card/verify.md?plain=1#L31-L52)

### Two proofs that were wrong before they were watched

**A negative watched passing.** The last row's test first ended at "typed words survive a new
URL", and that case cannot see the fault: both readings keep non-empty words. Injected, it was
watched **green**. The case the `null` sentinel exists for is a box the reader **emptied on
purpose**, and the test now clears it before changing the URL. Recorded in `AGENTS.md`.

**A claim about which layer refuses a bad field, read off the code rather than measured.**
`plan-command-shapes.ts` declares `'name?': 'string'`, so the first draft of
`asOptionalExternalRefs` said the shape refuses a mistyped name before the parser runs,
demoted the `typeof` to narrowing and collapsed two refusals into one. Probed against
`buildApp`: the shape refuses an unknown **key** (`{"error":"invalid_body"}`) and lets a
mistyped **value** through, so `name: 7` was answered `..._is_too_long` — `(7).length` is
`undefined`, `undefined > 300` is false, the ref is written with a number in its name column
and the tree read then fails its own response schema. Two codes now, both watched, and the
probe's answers are assertions rather than a sentence. Recorded in `AGENTS.md`.

### A browser proof that turned out not to be one

`the card is drawn on top of the rows below it` carried a `Proof:` comment naming a failure
that had never been observed. Injected — `raiseWhenOpen` narrowed back to
`columnId === 'name'` — it **passed**, and the reason is the other half of this change: the
hover surface added for the whole-cell hover is `position: absolute`, and an absolutely
positioned wrapper keeps the card on top by itself. Two fixes, either sufficient, and a
browser can only see that the card is visible.

The negative for the lift is therefore the jsdom one — `lifts the links cell over the pinned
layer while its card is open`, watched on `expected 1 to be 2` — and the browser check is the
end-to-end guarantee rather than the proof. The lift stays because it is the general rule: the
Name column's own 2026-08-08 fault is the same one, and it has no absolutely positioned
wrapper to save it. The comment in the spec now says all of this instead of the prediction.

### A third finding, from the pointer's own geometry

`the card stayed open after the pointer left it` failed for 30 seconds with the pointer parked
200px below the cell — and the card was **right to stay open**: five refs make it about 185px
tall, and it is a child of the span that owns the `mouseleave`, so resting on the card is
resting on the cell. The test's away-point moved sideways instead. Nothing in the product
changed for this; it is written down because the next person to write a hover test here will
park the pointer in the same place.

### One check kept although it cannot fail

`e2e/external-refs.spec.ts`'s `the card as a reader sees it` asserts only that the card is
visible; its point is the attached screenshot. It is a picture, not a gate, and it says so.

## CI

All six checks green on PR #365 — `gate` (format, lint, typecheck, test, build, the secrets
scan, the migration lint and `openspec validate`, on Linux with `ortools` installed) and all
four `pixels` shards plus the aggregate.

## The four locally-failing test tasks, none from this change

- `solver-py` — `ModuleNotFoundError: No module named 'ortools'`; not installed in this
  Python. Green on CI.
- `tool-devsync` — the 6 `durable dev poller` cases that fail on macOS on clean `main`.
- `tool-bootstrap` — 59 pass / 2 fail, both `configure.sh Caddyfile merge, executed` timing out
  at 120s; nx flagged the task **flaky** itself.
- `be-01` — 2052 pass / **0 fail**; the task's non-zero exit is 2 async teardown errors in the
  optimization-queue SQLite pump (`SQLITE_IOERR_VNODE` from a timer firing after a temp
  database was removed), in code this change does not touch.

## What this change does not do

- Saved plans do not capture a ref's name. `CANONICAL_PLAN_INPUT_SCHEMA_VERSION` stays at 1,
  and `saved-plan-input.ts` carries the reasoning at the line that drops the field: a name
  moves no date and no path restores a snapshot over live rows, so nothing can lose one.
- Nothing is fetched. A name is typed; `refLabelOf` reads a URL and no network.
