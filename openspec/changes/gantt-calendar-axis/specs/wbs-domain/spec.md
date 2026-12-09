## ADDED Requirements

### Requirement: The calendar scale binds the chart to the project's first working day

The [calendar scale](/apps/wbs/fe-01/src/components/wbs/gantt-geometry.ts) SHALL place all dated coordinates from the first working day,
using the same weekend normalization as the Start column. Fractions stay within their workday.
A nonempty span ending at a whole workday offset stops at the preceding workday's right edge.
Negative offsets remain unchanged for routes outside the schedule. The
[geometry suite](/apps/wbs/fe-01/src/components/wbs/gantt-geometry.test.ts) checks weekend and
fractional boundaries.

#### Scenario: fractions ride inside their workday

- **WHEN** the plan starts Monday 2026-08-10 and the scale is asked for 3.5
- **THEN** it answers 3.5, and for 4.75 it answers 4.75 — the Friday, whole and
  fractional, before any weekend has passed

#### Scenario: the weekend is a jump

- **WHEN** the same plan's scale is asked for 5, 5.25 and 10
- **THEN** it answers 7, 7.25 and 14 — Monday 2026-08-17 and Monday 2026-08-24

#### Scenario: a span that finished on the Friday

- **WHEN** a span runs from workday 3 to workday 5 on that plan
- **THEN** its start reads 3 and its end reads 5, not 7

#### Scenario: a span that runs into the Monday

- **WHEN** a span runs from workday 3 to workday 6
- **THEN** its start reads 3 and its end reads 8, so the weekend inside it is
  drawn across

#### Scenario: a project that starts on a Saturday

- **WHEN** the project's start date is Saturday 2026-08-08
- **THEN** the scale's origin is Monday 2026-08-10, `startOf(0)` is 0 and
  `startOf(5)` is 7 — the same answers as a plan that started on the Monday

#### Scenario: the band outside the schedule

- **WHEN** the scale is asked for −0.25
- **THEN** it answers −0.25 rather than throwing, so a mark routing left of the
  first day has a coordinate

### Requirement: One resolved calendar geometry places every mark

The [placed geometry](/apps/wbs/fe-01/src/components/wbs/gantt-geometry.ts) SHALL govern the bars, brackets, links, carets, ticks,
bands, gridlines, labels, canvas and axis. Starts and finishes use their respective scale
readings. The [mounted panel](/apps/wbs/fe-01/src/components/wbs/gantt-panel.test.tsx) checks the marks against one calendar fixture.

#### Scenario: every mark for one workday lands on one calendar day

- **WHEN** the plan starts Monday 2026-08-10, a row's slice starts at workday 5
  and the row's not-before date holds it at workday 5
- **THEN** the bar's `x`, the caret's point, the tick under a zero-day estimate,
  the axis cell above them and the label overlay's `left`
  (`7 × DAY_PX + CHART_PAD_PX`) all stand at calendar day 7

#### Scenario: a hand-off across a weekend

- **WHEN** a predecessor finishes at workday 5 and its successor starts at
  workday 5 on that plan
- **THEN** the arrow leaves calendar day 5 and arrives at calendar day 7, and
  the two bars do not touch

#### Scenario: the axis and the canvas are the same width

- **WHEN** the chart is drawn
- **THEN** the axis holds one cell per calendar day of the viewBox's schedule
  band, cell `k` standing at user-space `x = k`, and the two counts agree

### Requirement: Without a project start date the chart stays on the workday axis

Without a project start date, the [panel](/apps/wbs/fe-01/src/components/wbs/gantt-panel.tsx) SHALL use the original workday numbers.
The axis prints workday numbers, omits weekends and emphasizes every fifth gridline. Clearing
or restoring the date on an open chart SHALL change the coordinate system and labels together.

#### Scenario: the axis is the workday axis

- **WHEN** the plan has no start date and a slice starts at workday 5
- **THEN** the axis cell for workday 5 stands above that slice's bar, and the
  axis prints `5` rather than a date

#### Scenario: no weekend is drawn

- **WHEN** the plan has no start date and the horizon is 8
- **THEN** the axis holds 8 cells, none of them marked a weekend, and the heavy
  gridlines fall on 0 and 5

## MODIFIED Requirements

### Requirement: The calendar day is the SVG unit

The SVG unit SHALL be a calendar day on a dated plan and a workday on an undated plan.
The [placed geometry](/apps/wbs/fe-01/src/components/wbs/gantt-geometry.ts) uses a bar's drawn span for its width. A nonzero span has nonzero
width. A zero-day estimate keeps its tick. Each bar's `data-start` and `data-finish` SHALL keep
the original workday offsets. The viewBox contains the schedule and routing margins.

On a dated project, estimated bars, assumed bars and marks controlled by
Detail SHALL use the same calendar scale and retain their engine workday
`data-start` and `data-finish` values. Detail SHALL leave an assumed leaf bar
visible in both states and SHALL NOT change the first calendar day, the
canvas bounds, any estimated bar's position, or the scheduling facts.

These three dated unestimated-slice cases apply to a non-done leaf whose
placed slices are drawn separately. A done leaf keeps its one solid done
bar in place of its slices, with no `data-assumed`, as specified by
“A done work item draws one done bar over its fact span.”

#### Scenario: user space is the calendar

- **WHEN** the plan starts Monday 2026-08-10 and a slice runs 3.5 → 6
- **THEN** its bar has `x` 3.5 and `width` 4.5, `data-start` "3.5",
  `data-finish` "6", and the SVG viewBox holds 0 through the calendar horizon

#### Scenario: user space equals engine numbers

- **WHEN** the plan has no start date and a slice runs 3.5 → 6
- **THEN** its bar has `x` 3.5, `width` 2.5, `data-start` "3.5",
  `data-finish` "6", and the SVG viewBox holds 0 through the workday horizon

#### Scenario: a slice estimated at no days still says where it is

- **WHEN** an estimated slice sits at workday 3 with a duration of 0
- **THEN** a tick stands at its calendar position when the plan is dated, or
  workday 3 when it is not, and `data-start` and `data-finish` both read "3"

#### Scenario: the data attributes outlive the drawn width

- **GIVEN** a plan starting Monday 2026-08-10 with an unestimated slice at
  workday 3 and a zero engine duration
- **WHEN** the chart is read with Detail explicitly off and then on
- **THEN** its assumed bar is visible in both states at `x` 3 and `width` 2,
  spanning Thursday and Friday, with `data-start` and `data-finish` both "3"

#### Scenario: a workday number is not a coordinate

- **WHEN** a slice starts at workday 5 on that plan
- **THEN** its bar has `x` 7 and `data-start` "5"

#### Scenario: the workday is still the unit without a start date

- **WHEN** the plan has no start date and a slice starts at workday 5
- **THEN** its bar's `x` is 5, and no coordinate on the chart came from a scale

#### Scenario: an unestimated slice

- **GIVEN** a dated plan with an unestimated leaf slice placed at workday 3
  with zero engine duration
- **WHEN** the chart is read with Detail explicitly off and then on
- **THEN** its bar starts at that workday's calendar position and spans two
  workdays in both states, with a dashed outline, translucent fill and
  `data-assumed`, while its engine workday facts stay at 3
- **AND** it follows the number-first label including its width fallback and,
  when stacked, the single lane-stack label and its existing spill rule

#### Scenario: the horizon holds the assumed span

- **GIVEN** an unestimated slice at workday 3 is the last scheduled slice on
  a dated chart
- **WHEN** the chart is read with Detail explicitly off and then on
- **THEN** its two-workday placeholder is already visible and contained by
  the calendar horizon and canvas in both states
- **AND** the first calendar day, the horizon, the canvas bounds, the
  positions of any estimated bars, and the engine workday facts are identical

### Requirement: Calendar labels agree with the date columns

The dated axis SHALL draw one cell per calendar day from the first working day through the
horizon. Cell `k` sits at `x = k`. Saturday and Sunday are marked and shaded. Monday carries the
heavy gridline. Bar dates SHALL use the same workday mapping as the Start and End columns.
The [mounted cases](/apps/wbs/fe-01/src/components/wbs/gantt-panel.test.tsx) check both axes and the row dates.

#### Scenario: the panel and the columns agree

- **WHEN** the project starts Monday 2026-08-10 and a slice runs 3 → 5
- **THEN** the axis places that bar under Thursday 2026-08-13 through Friday
  2026-08-14, exactly the row's Start and End cells

#### Scenario: the weekend is on the axis

- **WHEN** the project starts Monday 2026-08-10 and the horizon reaches past the
  first week
- **THEN** the cells at 5 and 6 carry Saturday 2026-08-15 and Sunday 2026-08-16,
  both marked as weekend, and the cell at 7 carries Monday 2026-08-17 with the
  heavy gridline

#### Scenario: no start date

- **WHEN** the project has no start date
- **THEN** the axis prints workday numbers and no calendar dates

### Requirement: A bar explains itself and finds its row

The hover text SHALL name the binding floor, including the person and preceding slice
for a person floor. Clicking a bar or row label SHALL focus and reveal the Name cell in both
renderers. A not-before caret uses its calendar position and speaks the stored date. The
[panel](/apps/wbs/fe-01/src/components/wbs/gantt-panel.tsx) builds the bar's spoken dates from workday offsets. Its dates SHALL match the
row's Start and End cells.

#### Scenario: the reason is on the bar

- **WHEN** `Sand`'s slice is floored by Kat finishing `Strip`
- **THEN** its bar's hover text names Kat and `Strip`

#### Scenario: click lands on the row

- **WHEN** a bar of row `Sand` is clicked
- **THEN** `Sand`'s name cell is focused and scrolled into view

#### Scenario: a manual date is marked

- **WHEN** the plan starts Monday 2026-08-10 and a row holds
  start-no-earlier-than at workday 5
- **THEN** its row carries a not-before flag at x = 7, on the same day as the
  bar that starts there, and the flag's words name Monday 2026-08-17

#### Scenario: a coordinate is not a date

- **WHEN** the plan starts Monday 2026-08-10 and a slice runs workday 3 → 5
- **THEN** its words name Thursday 2026-08-13 and Friday 2026-08-14 — exactly
  the row's Start and End cells — and name neither Saturday 2026-08-15, which
  its end coordinate of 5 stands on, nor Monday 2026-08-17, which
  `addWorkdays(origin, 5)` gives

### Requirement: The canvas holds every mark

The [canvas](/apps/wbs/fe-01/src/components/wbs/gantt-panel.tsx) SHALL cover the calendar horizon, assumed spans and arrow routes
that extend outside the schedule. The routing band is `CHART_PAD_PX` on each side. Routes
retain out-of-schedule positions. The [browser cases](/apps/wbs/fe-01/e2e/gantt.spec.ts) check
the visible arrowheads and routes.

#### Scenario: an arrow into workday 0

- **WHEN** a successor starts at workday 0 and an arrow arrives at it
- **THEN** the arrow's head is painted, its route reaches left of calendar day 0
  and is inside the canvas

#### Scenario: an arrow off the last bar

- **WHEN** a predecessor finishes at the horizon
- **THEN** the route out past it is inside the canvas, which reaches past the
  calendar horizon by the same band

## RENAMED Requirements

- FROM: `### Requirement: The workday is the SVG unit`
- TO: `### Requirement: The calendar day is the SVG unit`
