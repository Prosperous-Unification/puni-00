## Why

Dany, 2026-09-01: **"interaction with the element must stop the spinner from
appearing; if user clicks and interacts with the element, no need to show the
tooltip; only show tooltip after prolonged hover without clicks"**.

`tool-hints-wait` made a tool hint wait three seconds behind a wait ring. It
reads the pointer resting as _"this reader does not know what this control
does"_ — but a reader who has just **pressed** the control has answered that
question themselves, in the strongest way available. The ring then fills beside
a cursor that is busy, and three seconds after a click the card arrives over
whatever the click just did.

And the `#` cell draws a card that repeats the screen. Dany, same message:
**"also remove tooltips from # cells; why it needed?"** Its fact is the row's
own number, and for `010` the card says `010`.

## What Changes

Pressing a control cancels its waiting tool hint and ring. Focus and child pointer events cannot restart it until the pointer leaves. Project facts still appear immediately. In the timing revision Dany requested “change 3000 to 2000, leave 400ms quiet”. Show the row number as a fact only when it overflows. [Hint interaction tests](/apps/wbs/fe-01/e2e/hints.spec.ts)

## Non-goals

- No memory of which controls have been pressed. The quiet lasts while the
  pointer stays, not for the visit — a control that stays silent for a reason
  the reader cannot see is worse than one that repeats itself.
- No new suppression for the keyboard. A focus that is not a press still opens
  both kinds at once.

## Constraints

- The press must beat the focus. Chromium focuses a `<button>` on mousedown, so
  a cancel that ran after `focusin` would be a card the click had already
  opened.
