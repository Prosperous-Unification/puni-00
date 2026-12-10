## ADDED Requirements

### Requirement: A bar's facts are its own slice's

Facts SHALL describe the drawn slice. Dates use its workday offsets and date-only formatting.
The person comes from the same chart read. The service team comes from the work item's label and
the estimate trio from the slice's role. Dependency names resolve against the full tree, including
hidden predecessors.

The [chart projection](/apps/wbs/fe-01/src/components/wbs/plan-chart-input.ts) owns those inputs.
The [bar facts](/apps/wbs/fe-01/src/components/wbs/gantt-panel.tsx) name absent or unresolved
values and distinguish an unestimated drawing from scheduled work.

#### Scenario: two roles on one leaf show different dates

- **GIVEN** a leaf whose Dev slice runs workdays 0→3 and whose QA slice runs
  3→5, on a project starting Monday 2026-08-10
- **WHEN** each bar's facts are read
- **THEN** the Dev bar says 10 Aug → 12 Aug and the QA bar says 13 Aug → 14
  Aug, and neither says the work item's whole 10 Aug → 14 Aug span

#### Scenario: a coordinate is not a date

- **GIVEN** that same QA slice, 3 → 5, whose bar is drawn to calendar day 5
- **WHEN** its facts are read
- **THEN** the finish is Friday 14 Aug — neither Saturday 15 Aug, the calendar
  day its right edge stands on, nor Monday 17 Aug, the fifth working day after
  the origin

#### Scenario: the trio is the bar's role's

- **GIVEN** a leaf estimated Dev `2/3/8` and QA `1/1/1`
- **WHEN** the QA bar's facts are read
- **THEN** they carry `1/1/1` and never `2/3/8`

#### Scenario: a predecessor a search narrowed away

- **GIVEN** `3.2 API` depends on `3.1 Design`, and a search leaves only the
  dependent row on screen
- **WHEN** the `3.2 API` bar's facts are read
- **THEN** they name `after 3.1 Design`

#### Scenario: a predecessor inside a collapsed branch

- **GIVEN** a dependency on a work item whose branch is collapsed
- **WHEN** the dependent bar's facts are read
- **THEN** the predecessor is still named by number and name

#### Scenario: nothing is blank

- **GIVEN** a project holding no roles, a slice nobody is assigned, a leaf with
  no estimate for its role, and a work item with no team
- **WHEN** each bar's facts are read
- **THEN** each says so in words — no role, unassigned, not estimated, no team
  — and no line is missing

#### Scenario: a team the directory read does not hold

- **GIVEN** a work item labelled with a team created after the client's last
  directory read
- **WHEN** its bar's facts are read
- **THEN** the team line names the unresolved state and the panel still draws

### Requirement: One hover surface serves the Name cell and the bar

The Name cell and Gantt bar SHALL use the [shared positioned surface](/apps/wbs/fe-01/src/components/wbs/hover-card.tsx).
The bar starts with the chart's own row label. Its [facts](/apps/wbs/fe-01/src/components/wbs/gantt-panel.tsx)
show the slice, its floor and the dependencies it waits for. Name notes remain Markdown on the
Name surface and SHALL be absent from the bar.

#### Scenario: the whole surface on a bar

- **GIVEN** `3.2 API` waiting on `3.1 Design`, Dev, Kat, team Platform,
  estimated `2/3/8`, with two days of float
- **WHEN** its bar's surface is shown
- **THEN** it reads `3.2 - API`, then `Dev · Kat`, then Platform, then the
  dates and duration, then `2/3/8`, then `Float 2 days`, then the floor
  sentence, then `after 3.1 Design`

#### Scenario: a bar on the critical path

- **GIVEN** a slice with no float
- **WHEN** its surface is shown
- **THEN** it reads `On the critical path — no float` and states no float
  figure

#### Scenario: no notes on a bar

- **GIVEN** a work item whose notes are three paragraphs
- **WHEN** its bar's surface is shown
- **THEN** the notes are absent from it, and the same work item's Name cell
  surface still renders them

#### Scenario: an unnamed row

- **GIVEN** a work item with an empty name
- **WHEN** its bar's surface is shown
- **THEN** the heading reads `<number> - (unnamed)`, exactly what the row's
  label reads

### Requirement: A bar is named and operable without a mouse

A bar SHALL expose its facts as its accessible name. Focus opens the surface and blur closes it.
Enter and Space SHALL navigate to its row and prevent the browser default. The shared surface
replaces the bar's native title. The [panel tests](/apps/wbs/fe-01/src/components/wbs/gantt-panel.test.tsx)
exercise the keyboard behavior.

#### Scenario: the accessible name survives

- **WHEN** a bar is rendered
- **THEN** it has an `aria-label` naming its work item, role, person, dates and
  floor, and no `<title>` element exists anywhere in the chart's bars

#### Scenario: tabbing to a bar shows its surface

- **WHEN** the keyboard moves focus onto a bar
- **THEN** that bar's surface is shown, and moving focus off dismisses it

#### Scenario: Space picks the row and does not scroll

- **WHEN** Space is pressed on a focused bar
- **THEN** the row's name cell is focused and scrolled into view, and the
  panel's own scroll position is unchanged

### Requirement: The hover surface opens, moves and dismisses predictably

The [placement helper](/apps/wbs/fe-01/src/components/wbs/hover-card-placement.ts) positions the
surface in viewport coordinates. It SHALL fit horizontally and flip above when space below is
insufficient. The hover delay cancels on departure. Scroll, a vanished anchor, or a new chart
read closes the surface, even if the same bar remains mounted. Only one bar surface SHALL open.

Touch in the ordinary pane SHALL navigate directly. In full screen, the first tap opens facts
and a second tap on the same bar takes the reader to its row. The
[Chromium cases](/apps/wbs/fe-01/e2e/gantt.spec.ts) measure placement and distinguish both touch paths.

#### Scenario: flipped near the bottom

- **WHEN** a bar within one surface height of the viewport's bottom is hovered
- **THEN** the surface is drawn above the bar and is fully within the viewport

#### Scenario: clamped near the right edge

- **GIVEN** a bar close enough to the viewport's right edge that a surface
  placed from that bar's left edge would end past `innerWidth`
- **WHEN** it is hovered
- **THEN** the surface's rectangle has a non-zero area, its left is at or past
  0, and its right is at or before `innerWidth`

#### Scenario: scrolling dismisses

- **GIVEN** a surface open on a bar
- **WHEN** the panel is scrolled
- **THEN** the surface is gone and no surface is left pointing at where the bar
  used to be

#### Scenario: crossing the chart opens nothing

- **WHEN** the pointer crosses several bars faster than the open delay
- **THEN** no surface is shown

#### Scenario: one at a time

- **GIVEN** a surface open on one bar
- **WHEN** another bar is hovered past the delay
- **THEN** the first surface is gone and only the second is shown

#### Scenario: the anchor is replaced by a refetch

- **GIVEN** a surface open on a bar
- **WHEN** a refetch lands and redraws the chart
- **THEN** the surface is closed rather than left over the new drawing

#### Scenario: a refetch the anchor survives

- **GIVEN** a surface open on a bar whose slice keeps its id across the refetch,
  so React reuses the same `<rect>` and nothing unmounts
- **WHEN** the refetched chart is drawn with different numbers
- **THEN** the surface is closed all the same

#### Scenario: a tap on a phone

- **GIVEN** the chart is in the ordinary pane
- **WHEN** a bar is tapped on a touch screen
- **THEN** the plan takes the reader to that row and no surface is shown

### Requirement: A bar's explanation uses the shared accessible surface

The bar SHALL use the same binding-floor explanation in its surface and accessible name.
Clicking a bar or row label SHALL scroll to and focus that row's Name editor.
The not-before caret uses its calendar position and keeps its native title for the stored date.
The bar's dates use workday arithmetic. The
[browser tests](/apps/wbs/fe-01/e2e/gantt.spec.ts) verify navigation and the painted chart.

#### Scenario: the reason is on the bar

- **WHEN** `Sand`'s slice is floored by Kat finishing `Strip`
- **THEN** its bar's surface names Kat and `Strip`, its `aria-label` says the
  same, and the bar holds no `<title>`

#### Scenario: the words arrive on focus too

- **WHEN** the keyboard moves focus onto `Sand`'s bar
- **THEN** the floor sentence is on screen without a pointer having touched the
  chart

#### Scenario: click lands on the row

- **WHEN** a bar of row `Sand` is clicked
- **THEN** `Sand`'s name cell is focused and scrolled into view

#### Scenario: a manual date is marked

- **WHEN** the plan starts Monday 2026-08-10 and a row holds
  start-no-earlier-than at workday 5
- **THEN** its row carries a not-before flag at x = 7, on the same day as the
  bar that starts there, and the flag's words name Monday 2026-08-17 in its own
  `<title>`

#### Scenario: a coordinate is not a date

- **WHEN** the plan starts Monday 2026-08-10 and a slice runs workday 3 → 5
- **THEN** its words name Thursday 2026-08-13 and Friday 2026-08-14 — exactly
  the row's Start and End cells — and name neither Saturday 2026-08-15, which
  its end coordinate of 5 stands on, nor Monday 2026-08-17, which
  `addWorkdays(origin, 5)` gives
