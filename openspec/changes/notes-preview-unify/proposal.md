## Why

Dany, 2026-09-12, four things in one message:

1. **"i don't see the button, i think that the preview md overflowed the screen and it is there"**
2. **"it also overflows the screen which is an issue on it's own"**
3. **"when i edit and see the preview - the notes icon must not trigger another preview pop-up"**
4. **"the preview during editing and the pop-up that will be shown on hover must be identical (in
   size, content)"**

The editing preview was a hand-rolled panel: `position: absolute; left: 100%; width: min(1000px,
55vw)`, with no clamp. On a wide or far-right Name cell it ran off the right of the screen (2),
taking its Done button with it (1). The hover preview, by contrast, goes through `HoverCard`, which
measures the room beside the cell and clamps to it. So the two were different surfaces (4), and the
marker still opened its hover card on top of the editing one (3).

## What Changes

Use the same hover preview to render the editing box’s live text with the same placement, width, scroll behavior and content. Keep Done reachable at the top without changing the measured card size. Focusing the editor dismisses the hover card and suppresses its marker while editing. [Notes preview scenarios](specs/wbs-domain/spec.md)

## Non-goals

- No change to what the card renders, or to Escape/Done saving (they are unchanged).
- No change to the hover preview's own trigger or timing.

## Constraints

- The live text stays the panel's own state, off the box's events: holding it in the cell
  re-renders the uncontrolled box per keystroke (`plan-row-render-cost`), and a re-render inside the
  blur puts the last save back into it.
- The editing signal is a ref driven by the box's `focus`/`blur` events, not `document.activeElement`
  — jsdom leaves the active element stale after a dispatched blur.
