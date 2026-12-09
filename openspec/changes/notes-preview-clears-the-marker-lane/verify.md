# verify — notes-preview-clears-the-marker-lane

## Commands

[Recorded command outcomes (7)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/notes-preview-clears-the-marker-lane/verify.md?plain=1#L5-L13)

## Failure proofs

[Recorded fault injections (3)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/notes-preview-clears-the-marker-lane/verify.md?plain=1#L17-L21)

## The check that could not fail, and how it was found

The first cut of `leaves the marker lane clear` typed **one sentence** of notes into each of the
three rows, and it was watched **passing** with `clearsMarkerLane` removed. The card shrinks to
fit its content, so a short paragraph laid out around 300px inside a 555px cell — its right edge
was 200px clear of the marker lane whatever the placement said. The assertion was true, about a
card that was never anywhere near the fault.

It types a paragraph now, and the precondition is asserted before the claim: `cell.x +
card.width > below.x` — the card is wide enough to reach the lane from its cell's own left edge,
so the only thing that can keep it off the lane is the pull. Both faults were then watched.

R5 #24 in `AGENTS.md`: **a geometry proof needs a box big enough to commit the fault.**

## What jsdom cannot see here

The whole change is a computed layout: `left: -24px` against a `max-width: min(640px, 100%,
100vw)` inside a `position: sticky` `<td>`. jsdom reports the declarations and lays nothing out,
so it can see neither the card's right edge nor the marker it covers. The pointer walk down the
lane — three markers, each asserted — is a browser's fact too.
