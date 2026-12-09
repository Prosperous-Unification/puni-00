## ADDED Requirements

### Requirement: A calendar marker annotates an absolute date and is not work

A project SHALL support named markers on absolute calendar dates with an optional colour.
Markers SHALL stay outside work-item rows, dependency and capacity inputs, levelling, priority
bands, critical-path calculations and saved-plan inputs. The scheduler SHALL receive no marker
field or argument. [Schedule and SQL checks](/apps/wbs/be-01/src/controller/calendar-marker-identity.db.test.ts) · [Saved-plan capture](/libs/wbs/adapters/store-sqlite/src/saved-plan-capture.db.test.ts)

#### Scenario: the schedule projection is identical with markers and without

- **WHEN** a project's schedule is requested, then five markers are added on
  dates inside its span, then the schedule is requested again
- **THEN** the whole response body with `seq` deleted is identical, while `seq`
  itself has advanced

#### Scenario: a marker is not a work item

- **WHEN** a marker is created on a project
- **THEN** the project's work-item count and rows are unchanged, and the domain
  scheduler's call site gains no argument

#### Scenario: a schedule read never reaches the marker table

- **WHEN** the schedule is read for a project that has markers
- **THEN** no SQL statement issued by that read names `calendar_marker`

#### Scenario: markers stay out of a saved plan

- **WHEN** a project with markers is captured into a saved plan
- **THEN** the captured input bytes contain no marker, and the capture's
  `input_sha256` equals that of the same project with every marker deleted

### Requirement: The header day cell is the marker's interaction surface

Clicking a dated HTML axis cell SHALL use its published date. Hover opens the day card independently.

An empty date SHALL open a composer with its name field focused. A populated date SHALL open
a sheet listing every marker on that day, with rename, recolour and delete on each row. Add
SHALL open an empty composer for the same date.

[Mounted day-sheet checks](/apps/wbs/fe-01/src/components/wbs/gantt-panel.test.tsx)

#### Scenario: clicking an empty dated cell goes straight to a name field

- **WHEN** the axis cell whose `data-axis-date` is `2026-09-17` has no markers
  and is clicked
- **THEN** the day sheet opens reporting `2026-09-17` with the composer already
  open, an empty name field focused, and a colour already chosen

#### Scenario: clicking a populated cell lists what is there and offers another

- **WHEN** markers `Client demo` and `Ops freeze` both exist on `2026-09-17`
  and that cell is clicked
- **THEN** the sheet lists both with their colours, each offering rename,
  recolour and delete, and offers an add action

#### Scenario: a single existing marker is still a list, not an edit

- **WHEN** exactly one marker exists on `2026-09-17` and that cell is clicked
- **THEN** the sheet lists that one marker and still offers the add action, so
  a second marker on that date is reachable in one click

#### Scenario: hover and click do not fight

- **WHEN** the pointer hovers a dated cell and then clicks it
- **THEN** the day surface opens on hover and the composer opens on click, and
  neither closes the other by opening

### Requirement: The day cell is a control and carries a control's contract

A dated cell SHALL be a focusable button with a visible focus indicator. Enter and Space
SHALL activate it. Its accessible name SHALL identify the date and any marker count.
It SHALL advertise a dialog and report whether that cell's composer or sheet is open.

An undated cell SHALL remain focusable with `aria-disabled="true"`. Its accessible name
SHALL identify the workday and the missing start date. Click, Enter and Space SHALL
announce the refusal through the live region. It has no dialog attributes.

[Mounted keyboard and ARIA checks](/apps/wbs/fe-01/src/components/wbs/gantt-panel.test.tsx) · [Browser focus check](/apps/wbs/fe-01/e2e/gantt.spec.ts)

#### Scenario: the keyboard reaches the refusal

- **WHEN** an undated plan is rendered, a cell is focused and Enter is pressed,
  and again with Space
- **THEN** the cell carries `role="button"`, `tabIndex={0}` and
  `aria-disabled="true"`, no sheet opens in either case, and the refusal text
  appears in the live region in both

#### Scenario: the keyboard opens the day sheet

- **WHEN** a dated cell is focused and Enter is pressed, and again with Space
- **THEN** the day sheet opens in both cases

#### Scenario: the cell announces its date

- **WHEN** a dated cell with two markers is focused
- **THEN** its accessible name names that cell's date and reports two markers

#### Scenario: undated cells are focusable but announce themselves unavailable

- **WHEN** a plan with no start date is rendered
- **THEN** every axis cell is focusable and carries `role="button"` and
  `aria-disabled="true"`, each is reachable by role **and** by an accessible
  name that names both its workday position and the missing project start
  date, and none carries `aria-haspopup` or `aria-expanded`

### Requirement: An undated plan refuses the click and says why

Activating a workday cell SHALL visibly report the missing project start date. It SHALL
open no composer and issue no create request.

The API SHALL accept an absolute date for an undated project and refuse a workday number.
The stored marker SHALL appear in the list and become drawable once the axis includes its date.

#### Scenario: an undated project still stores a real date

- **WHEN** a project with no start date is sent a marker on `2026-08-19`
- **THEN** the marker is stored and returned by the list, and no chip is drawn
  because the axis has no dates to draw it on

#### Scenario: a workday number is refused as a date

- **WHEN** a create for that same project carries the string `"7"` as its date
- **THEN** it is refused by the `IsoDate` validator with no row written

#### Scenario: the workday axis refuses

- **WHEN** a project has no start date and a cell of its workday axis is clicked
- **THEN** no composer opens, a message names the missing project start date,
  and the client issues no create request

#### Scenario: adding a start date enables the same cell

- **WHEN** that project is given a start date and the panel re-renders
- **THEN** the axis is a calendar axis, every cell carries `data-axis-date`,
  and the click opens the composer

### Requirement: Many markers may share a date

A date SHALL NOT be a unique key. Multiple markers on one date SHALL stack in
one axis band and SHALL collapse to a count with a list on hover or tap once
more markers exist than the band can show at the current zoom.

The overflow button SHALL show `+N` for the hidden markers on that day. The
[chart](/apps/wbs/fe-01/src/components/wbs/gantt-panel.tsx) defines the capacity for
each zoom level. The [mounted cases](/apps/wbs/fe-01/src/components/wbs/gantt-panel.test.tsx)
check the visible chips and button count together.

#### Scenario: a second marker on the same date is accepted

- **WHEN** a marker exists on `2026-09-17`, **that date being inside the drawn
  horizon**, and a second is created on the same date
- **THEN** both are stored, and the axis cell reports two markers

#### Scenario: overflow collapses to a count

- **WHEN** more markers sit on one date **inside the drawn horizon** than the
  band shows at 28px per day
- **THEN** the cell shows a count, and the full list is reachable by hover or tap

### Requirement: Markers are drawn without changing the bar layer

A marker SHALL be drawn as a chip in the axis band anchored to its day. The
chart body SHALL carry **one 1px vertical rule per occupied date**, not one per
marker, drawn **behind** the bars, opaque (see the contrast bar below).

**One per date, because per-marker is not drawable.** Markers sharing a date
share an axis offset, so N per-marker rules would be N coincident 1px lines and
only the last in source order would be visible — the design would specify a
colour it cannot show, and which colour won would be an accident of iteration
order. The rule's colour SHALL therefore be the colour of the **first** marker
on that date in the total order below (`created_at` then `id`), which is the
same marker whose chip the band shows first, so the rule always names a chip
the reader can see. At 4px per day the band shows exactly one chip, and it is
that one.

Lane-splitting the day was the alternative and is rejected on the narrow rung:
a 4px cell has no room for two 1px rules and a gap, so a lane rule would have to
degrade to one-per-date at 4px anyway, and a treatment that is two things at
different zooms is worse than a treatment that is one.

Nothing SHALL be drawn over a bar. Bar fill and the critical-path
`stroke-foreground [stroke-width:2]` SHALL keep full contrast.

**"Fully opaque over it" is false of one bar kind, and the guarantee SHALL be
stated as it actually holds** (round-12 Sol review, Important). An **assumed**
bar carries `[fill-opacity:0.35]` by design (`ASSUMED_BAR_CLASSES` in
`gantt-panel.tsx`), so a rule painted behind one shows through it exactly as
the gridlines, zebra band and weekend column beneath it already do. That is the
treatment's purpose and this feature SHALL NOT special-case it: masking the rule
under assumed bars alone would give the marker a paint privilege none of the
five existing marks has. So the guarantee is **geometry and class, plus pixels
over opaque bars**: no bar's `x`, `width`, fill class or critical-path stroke
SHALL change, and an **opaque** bar's pixels SHALL be identical with and without
the marker. Over an assumed bar the rule is visible through the translucency,
and **at least one pixel inside that bar's own footprint SHALL differ** from the
same plan without the marker.

**"Any pixel difference is confined to that footprint" was the vacuous form of
that last sentence** (round-13 Sol review, Important; round-14 Gemini review
caught it surviving here after the scenario and slice were fixed). Zero
differing pixels satisfy it, so a rule masked under assumed bars — the one
failure this sentence exists to forbid — passes it; and read over the whole
chart it rejects the correct renderer, whose rule differs everywhere it is
drawn. The requirement, its scenario and slice 9.2b now all say the same thing:
crop to the footprint and require a difference inside it.

**The rule SHALL be 1px on screen at every rung, and that needs a mechanism
rather than a width** (round-12 Sol review, Important). The chart's SVG user
space is days by rows and is stretched non-uniformly to `dayPx`
(`viewBox` days×rows with `preserveAspectRatio="none"` on the chart `<svg>` in
`gantt-panel.tsx`),
so a stroke of one user unit is **a day wide** — 28, 12 or 4 CSS pixels across
the ladder. Today's leading edge already carries `vectorEffect="non-scaling-stroke"`
for precisely this reason (the today leading-edge `<line>` in
`gantt-panel.tsx`). The marker rule SHALL
carry `vector-effect: non-scaling-stroke` and SHALL render one CSS pixel wide at
every rung.

**The proof SHALL NOT be `getComputedStyle().strokeWidth`** (round-13 Gemini
review, Critical). `vector-effect` changes how the stroke is transformed at
rasterization and does not rewrite the computed value of `stroke-width`, so that
reading is `1px` with the property present and with it removed — an oracle no
fault can move. The property SHALL be asserted as an **attribute** in the jsdom
tier and the **painted** width measured at more than one rung in the browser
tier, which is the only tier that rasterizes.

**Nor SHALL the browser proof be the rule element's bounding box** (round-14 Sol
review, Critical). The rule is a vertical `<line>` with `x1 === x2`, and this
repository's own browser fixture records that such a line **has no area and is
reported hidden** (`apps/fe-01/e2e/gantt.spec.ts:415-418`, which opens its chart
on the row labels for exactly that reason). A zero-area box cannot carry a
painted stroke width: the correct renderer does not reliably report `1`, and
removing `vector-effect` does not widen the box, because the stroke is painted
outside the geometry the box measures. The browser proof SHALL therefore be
**paint-aware** — the painted width read off the pixels — at more than one rung.

**That width SHALL be bounded rather than exact** (round-15 Gemini review,
Critical). The rule sits at an integer user coordinate and the chart's
horizontal map is `x * dayPx + CHART_PAD_PX` with all three integers
(`CHART_PAD_PX` in `gantt-panel.tsx`), so a 1 CSS pixel non-scaling stroke is
centred **on** a pixel boundary and rasterizes at partial coverage into the two
columns it straddles — and nothing in the component sets `shape-rendering` to
opt out.
"Exactly one painted column" would therefore fail the correct renderer, which is
the same shape of error as the bounding box it replaced. The requirement is a
hairline against a day: **1 or 2 painted columns**, against the 28 and 4 a
scaling stroke paints — bounded on both sides, since "at most 2" is satisfied by
a rule that never paints at all. Telling 1 CSS pixel from 2 is not this proof's
job; the declared width and the mechanism are the jsdom tier's, and **the
declared width SHALL be asserted there** (round-16 review, Critical) — a
`strokeWidth={2}` rule carrying `non-scaling-stroke` paints two columns at every
rung and would otherwise satisfy every check in this design while violating this
requirement.

**The EFFECTIVE width SHALL be asserted too, in the browser** (round-17 review,
Critical). The presentation attribute is the bottom of the SVG cascade, so an
inline `style={{ strokeWidth: 2 }}` leaves the attribute reading `1`, passes
every jsdom equality, and still paints two columns inside the bound above. The
browser tier SHALL therefore assert a computed `stroke-width` of `1px`. That is
**not** a return to the oracle this section rejects: computed style cannot see
`vector-effect`, which is why it fails as proof of the _mechanism_; it reports
the width the cascade resolved to, in user units, which is the one job it is
admitted for. It is blind to the `viewBox` exactly as the attribute is — a rule
with no `vector-effect` still computes to `1px` while rasterizing a day wide —
so it adds cascade coverage to the attribute equality and nothing else. The
painted columns remain the only assertion that reads the screen.

**Three assertions still do not bound the rule, because two of them read a
queried element rather than the painted one** (round-18 review, Critical). The
rule SHALL therefore be a `<line>` element, asserted as such, and SHALL be
opaque, asserted as such. Without the first, a `<g>` carrying the marker
attribute and a declared width of 1 satisfies both width assertions while the
`<line>` inside it paints at 2. Without the second, a `strokeOpacity` of `0.4`
satisfies all three — a translucent hairline still differs from the baseline in
one or two columns — while violating the opacity requirement below, which had
no scenario of its own until this round.

**"Behind the bars" SHALL NOT be the whole ordering.** The body paints six
marks before any bar, and the marker rule SHALL take one named slot among them:
after the weekend columns (`data-gantt-weekend`), the zebra row bands, the
pointed row's light (`data-gantt-row-lit`), today's tinted column
(`data-gantt-today`), the gridlines (`data-gantt-gridline`) and today's leading
edge (`data-gantt-today-edge`), and before the row hit lines, the dependency
marks and every bar. Paint order in SVG is source order, so the slot is a
position in `marksOverLight` and not a `z-index`.

The rule SHALL carry `pointer-events: none`. A marker's interaction surface is
the axis chip; nothing in the body may take a pointer away from the row hit
lines, which are deliberately not `pointer-events: none` themselves.

A marker on today's date SHALL therefore draw **over** today's leading edge.
Today SHALL remain findable because it is marked twice — a tinted column a whole
day wide as well as the 1px edge — and a 1px rule cannot cover the column. The
reverse order would hide a marker the user had just placed on today, which is
the silent absence this design refuses elsewhere.

At 4px per day the rules SHALL be suppressed when the density defined below
exceeds `MARKER_RULE_MAX_PER_100PX`, leaving the chips alone. That constant
SHALL be **6** and SHALL be named in code with a pixel assertion over it: 100px
holds 25 days at that rung, so six rules is one per ~16px and seven would put
two inside one heavy-gridline week.

**Density SHALL be counted over rule positions, and the window SHALL be the
viewport.** The measure is `occupiedDatesInViewport / viewportWidthPx * 100`,
compared with `>` — strictly exceeding 6 suppresses, exactly 6 draws. Two
things this makes explicit, both of which an earlier draft got wrong by
counting _markers_ over an unnamed window: seven markers on a single date are
one rule position and SHALL NOT suppress anything, and the window is
viewport-normalised rather than a sliding 100px scan, so the answer does not
depend on where the scan starts.

Suppression SHALL apply at the 4px rung only, and the reason is arithmetic
rather than symmetry. At 28px per day a 100px window spans 3.6 days, so it can
hold at most 4 rule positions and the threshold is genuinely **unreachable**. At
12px it spans 8.3 days and can hold **9**, so the threshold _is_ reachable
there — the earlier claim that both wide rungs were unreachable was false — and
suppression is nonetheless withheld, because at 12px nine rules are one per
≥12px and do not smear. The threshold exists to stop 1px lines merging into a
wash, and at 12px they do not merge.

A marker SHALL find its day by locating its `IsoDate` in the rendered
`AxisDay[]`, through the same generalised lookup today uses
(`todayOffset` in `gantt-panel.tsx`). A marker SHALL NOT compute its own
offset from a date, and SHALL NOT read `CalendarScale` — that interface takes
a **workday** number and returns a calendar offset, so an absolute date is
already past it.

A date absent from the rendered axis SHALL return no offset and draw nothing.

**The viewport scopes the density measure and nothing else.** An unsuppressed
occupied date SHALL carry its rule whether or not it is scrolled into view: the
chart is one full-width SVG inside an overflow scrollport, and the export clones
it, so a renderer that virtualized rules to the visible interval would drop them
from the downloaded chart while every viewport-scoped count still agreed
(round-11 Sol review, Important). There SHALL therefore be no viewport
virtualization of rule elements, and the guarantee SHALL be proved by an
assertion over the unfiltered horizon rather than by any count the visible
interval bounds.

#### Scenario: the bar layer is untouched at the widest zoom

- **WHEN** a marker is added crossing an existing bar at 28px per day
- **THEN** every bar's `x`, `width` and critical-path stroke are unchanged from
  the same plan without the marker

#### Scenario: the rule sits behind the bars

- **WHEN** a marker's rule crosses a bar
- **THEN** the rule element precedes the bar element in paint order, the bar's
  geometry, fill class and critical-path stroke are unchanged, and an opaque
  bar's pixels are identical with and without the marker

#### Scenario: an assumed bar keeps its deliberate translucency

- **WHEN** a marker's rule crosses an assumed bar
- **THEN** the bar still carries `[fill-opacity:0.35]`, the rule still precedes
  it in paint order, and at least one pixel inside that bar's footprint differs
  from the same plan without the marker

#### Scenario: the rule is an opaque 1px line at every rung of the zoom ladder

- **WHEN** a plan whose only marker is that marker, on an in-horizon date, is
  rendered at 28px, at 12px and at 4px per day —
  every rung, since a fault conditioned on one of them would otherwise reach no
  rasterized assertion, and the two ends are what make the mechanism visible,
  because one rung alone cannot tell a non-scaling stroke from a width that
  happens to equal that rung's day pixels
- **THEN** its rule is a `<line>` element, declares a stroke width of 1,
  resolves to a computed `stroke-width` of `1px`, computes `stroke-opacity` and
  `opacity` of `1`, carries `vector-effect: non-scaling-stroke`, and the run of
  columns **that element alone** paints — the same clip taken with it visible
  and with it hidden — is 1 or 2 CSS pixels wide at both rungs, a hairline
  rather than the 28 and 4 a scaling stroke would paint
- **AND** the chart body with that element hidden is **pixel-identical** to the
  chart body with no marker at all, so that no second rule primitive — stacked
  on it, abutting it, or drawn in another row band — can supply ink the marker
  is credited with while the assertions read only the tagged one
- **AND** the rule spans the body rather than the sampled band: its `y1` is the
  top of the chart's user space and its `y2` is the bottom
- **AND** the rule's `stroke` resolves to a colour carrying no alpha, and every
  element from the rule up to the chart `<svg>` computes an `opacity` of `1`,
  since neither `stroke-opacity` on the rule nor `opacity` on the rule can see
  an alpha in the colour or an `opacity` on an ancestor

#### Scenario: dense markers drop the rule at the tightest zoom

- **WHEN** the occupied dates within the viewport exceed the density threshold
  at 4px per day
- **THEN** no rules are drawn, and every chip remains

#### Scenario: an off-screen unsuppressed date still carries its rule

- **WHEN** a plan at 4px per day holds occupied dates inside and outside the
  viewport and the density measure is below the threshold
- **THEN** every unsuppressed occupied date in the horizon carries a rule,
  including the dates scrolled out of view

#### Scenario: many markers on one date are one rule position

- **WHEN** a plan whose only markers are seven markers sitting on a single
  date **inside the drawn horizon** is shown at 4px per day
- **THEN** one rule is drawn in the first marker's colour, the density threshold
  is not reached, and the band shows one chip with `+6`

#### Scenario: a marker on today is visible and today is still findable

- **WHEN** a plan whose only marker is placed on today's date, **today being
  inside the drawn horizon**, is shown
- **THEN** its rule element follows `data-gantt-today-edge` in paint order, and
  the tinted `data-gantt-today` column is still present at that offset

#### Scenario: a marker on a weekend clears the weekend column

- **WHEN** a plan whose only marker is placed on a Saturday inside the horizon
  is shown
- **THEN** its rule element follows that day's `data-gantt-weekend` column in
  paint order, and the weekend column is unchanged from the same plan without
  the marker

### Requirement: The downloaded chart carries its markers

The standalone SVG SHALL preserve the live axis's drawn chips, their colours and day positions,
and the rules shown at that rung. The [export builder](/apps/wbs/fe-01/src/components/wbs/gantt-panel.tsx)
uses the live band's density and horizon limits. It SHALL draw a legend entry for each exported
chip in `(date, created_at, id)` order, with a swatch and visible date and name. The SVG viewBox
SHALL contain the whole legend. The exported overflow indicator remains an open decision.

The [mounted export tests](/apps/wbs/fe-01/src/components/wbs/gantt-panel.test.tsx) check chip
membership, positions and rule suppression. The [Chromium download test](/apps/wbs/fe-01/e2e/gantt.spec.ts)
measures the legend in its downloaded viewBox.

#### Scenario: a downloaded chart shows chip and rule together

- **WHEN** a plan with two markers **on distinct dates inside the drawn
  horizon** is exported below the density threshold
- **THEN** the SVG contains a chip for each at its day's x, in its colour, **one
  rule per occupied date** carrying that date and that colour, and each rule has
  a chip at the same date in the same colour

#### Scenario: a downloaded chart names the markers it draws at every rung

- **WHEN** a plan with two markers **on distinct dates inside the drawn
  horizon** is exported at 28px per day and again at 4px
- **THEN** both markers' names appear as text in the exported markup at both
  rungs

#### Scenario: the legend is readable rather than merely present

- **WHEN** a plan with two markers on distinct in-horizon dates is exported
- **THEN** the legend carries one row per **drawn chip** in the band's
  `(date, created_at, id)` order, each row carrying that chip's swatch colour
  and its `date` beside its `name`, and the last row lies wholly inside the
  exported `viewBox`

#### Scenario: the legend names what the file draws and nothing else

- **WHEN** a plan whose only markers are three markers sharing one date
  **inside the drawn horizon** is exported at the 12px rung, where
  `MARKER_BAND_MAX_PER_CELL` is 2
- **THEN** the file draws two chips and the legend carries exactly those two
  rows, and the capped-out marker has **no legend row**

#### Scenario: the export drops nothing the screen shows

- **WHEN** a plan with markers is exported at 4px per day with rules suppressed
  by the density threshold
- **THEN** the SVG shows the same chips and the same absence of rules as the
  screen

### Requirement: Automatic colour is deterministic from the marker's identity

An automatic marker colour SHALL depend only on its id, using the id hash modulo the fixed eight-entry palette. Pinned ids SHALL produce more than one colour. The colour SHALL survive deletions and renames. Every API response SHALL carry the resolved colour, including when storage represents automatic colour as absent. A valid user choice overrides automatic colour.

Both the chip fill and the 1px body rule SHALL be opaque and clear 3:1 against every area behind them. The rule crosses weekend, zebra, pointed-row and today fills in paint order. The pointed row replaces earlier fills. This yields ten rule surfaces per theme. A chip sits over the base or weekend surface. The gridline and today's leading edge are covered strokes. A refusal SHALL name a failing backdrop. Both the composer before sending and the server before writing SHALL validate a custom fill.

The chip label SHALL use the higher-contrast of black and white with a minimum contrast of 4.5:1. Choosing ink is total for opaque fills. The palette, hash vectors, composited surfaces and executable contrast checks are owned by the [colour module](/libs/wbs/domain/domain/src/marker-color.ts) and [its tests](/libs/wbs/domain/domain/src/marker-color.test.ts).

#### Scenario: the API refuses what the composer would have refused

- **WHEN** a custom colour below 3:1 against some dark backdrop is posted
  directly to the API, bypassing the composer
- **THEN** the write is refused and no row is written

#### Scenario: the composer does not send a colour it can already refuse

- **WHEN** a custom colour below 3:1 against some dark backdrop is entered in
  the composer and submit is pressed
- **THEN** no create request is sent and the refusal names the failing backdrop

#### Scenario: the label ink is chosen, not fixed

- **WHEN** label ink is chosen for an opaque black fill and an opaque white fill
- **THEN** the black fill gets white ink and the white fill gets black ink, each clearing 4.5:1

#### Scenario: the chip paints the ink that was chosen

- **WHEN** a marker whose colour is a light palette entry is drawn in the axis
  band
- **THEN** its label is painted in the ink the chooser returns for that fill

#### Scenario: colour survives a deletion

- **WHEN** three markers are created and the first is deleted
- **THEN** the remaining two keep the colours they had

#### Scenario: the same id yields the same colour

- **WHEN** the same marker id is assigned a colour twice
- **THEN** the two are equal

#### Scenario: pinned ids land on their pinned colours

- **WHEN** the automatic colour is taken for each of the pinned id vectors
- **THEN** each equals the palette entry written down for it, and at least two
  of the vectors differ from each other

#### Scenario: renaming a marker does not recolour it

- **WHEN** a marker with an automatic colour is renamed
- **THEN** its colour is unchanged

### Requirement: The composer issues the marker id so its colour preview is true

The composer SHALL generate the marker's v4 UUID and SHALL send it in the create
request, and the automatic colour it previews SHALL be the colour the created
marker has. A preview the create can contradict is worse than none: it invites
the user to accept a colour they will not get.

be-01 SHALL accept a client-supplied id and SHALL fall back to its existing
`Clock.newId()` when the body omits one, so every other caller of that port is
unchanged.

**The create body SHALL call that id `markerId`, not `id`.** The create's path is
`/api/projects/:id/calendar-markers`, so `id` on this API already means the
project. `apps/mcp-01`'s `openapi-tools.ts` derives one MCP tool per operation
from `apps/be-01/openapi.json` and flattens path and body inputs into a single
argument object; its `claim()` throws on a name declared in both places rather
than ship a tool where one input silently overwrites the other, so a create body
spelling it `id` takes the whole MCP server down at build time rather than
degrading. Renaming the _path_ parameter instead is not available: memoirist
refuses two different parameter names in the same position, so `:projectId` here
would mean renaming `:id` across every `/api/projects/:id/...` route in be-01.
`markerId` is what the `PATCH` and `DELETE` paths already call this same value.
The **domain** field stays `id` — inside the service there is no project id to
collide with — so the two names meet in exactly one mapping line in the handler.

A create whose `markerId` already exists SHALL be refused with no row written and
no existing marker modified. Ids are v4 UUIDs, so a collision is a defect or an
attack, never ordinary traffic, and merging into the existing row would let a
caller overwrite a marker it cannot otherwise address.

#### Scenario: the previewed colour is the created colour

- **WHEN** the composer opens on an **empty in-horizon date**, previews the
  automatic colour for its generated id, and the marker is submitted
- **THEN** the created marker's chip is that same colour

#### Scenario: an omitted id is issued by the server

- **WHEN** a create arrives with no `markerId`
- **THEN** the marker is created with a server-issued id

#### Scenario: a duplicate id is refused

- **WHEN** a create repeats the id of an existing marker
- **THEN** the write is refused, no row is added, and the existing marker's
  name, date and colour are unchanged

#### Scenario: an unreadable custom colour is refused

- **WHEN** a custom colour below the contrast bar over some backdrop is
  submitted — one below it on the bare dark background, one clearing every bare
  background and failing only over a composite, and one clearing 19 of the 20
  backdrops and failing only over the light pointed-row light under the today
  tint
- **THEN** no marker is written and the composer names the failing backdrop in
  each case

### Requirement: A marker's date is a project-local calendar date

A marker SHALL store an `IsoDate` with no time component and no per-user
timezone, the same type the calendar axis is built from. A marker is a day on
a chart, not an instant.

A marker whose date falls outside the current horizon SHALL be stored and
SHALL simply not be drawn; it SHALL reappear when the horizon covers it.

#### Scenario: a marker outside the horizon is kept

- **WHEN** a marker is created and the plan later shortens past its date
- **THEN** the marker is still stored and returned by the API, and no chip is
  drawn

#### Scenario: a marker reappears when the horizon grows back

- **WHEN** that marker is the plan's only marker and the plan is lengthened
  again so its horizon covers its date
- **THEN** the chip is drawn at that date's axis offset

#### Scenario: no timezone shift

- **WHEN** a marker on `2026-09-17` is read by a client in any timezone
- **THEN** it reads `2026-09-17`

#### Scenario: a date near the UTC day boundary is stored as picked

- **WHEN** a client at UTC+13 creates a marker on the axis cell for
  `2026-09-17`, at a local instant whose UTC date is `2026-09-16`
- **THEN** the stored date is `2026-09-17` — the cell the user clicked — and no
  instant is converted anywhere on the path

#### Scenario: a date is never coerced through a `Date`

- **WHEN** `2026-9-17`, `2026-09-17T00:00:00Z` and `not-a-date` are each
  submitted as a marker's date
- **THEN** each is refused, and no row is written for any of them

### Requirement: Markers persist per project and broadcast their change

Markers SHALL live in a project-scoped child table with a `project_id`
foreign key cascading on project delete, added by an additive forward
migration that alters no existing table — blue and green share one SQLite file
through a swap.

Create, rename, recolour and delete SHALL each emit one content-free
`calendar_markers_changed` on `ProjectEvent`, matching the four `*_changed`
members already there; the client re-reads.

**The re-read is the half that matters and SHALL be proved.** Emitting the event
is not the guarantee — a second client already viewing the project SHALL show the
change without a reload. An event nobody acts on is a broadcast into an empty
room, and it passes every test that only counts emissions.

Markers SHALL be scoped to one project. A read of one project SHALL return none
of another's, and a mutation naming a marker of another project SHALL be refused
with no row changed.

**Every mutating route SHALL carry that scope independently, and `DELETE` is the
one that does not share a route with the others.** Rename and recolour are two
bodies through one `PATCH`, so scoping the patch scopes both; the delete is its
own route with its own predicate, and a delete matched on marker id alone
removes another project's row through this project's route while every
rename-based isolation case still passes (round-11 Sol review, Important). The
delete's predicate SHALL name the project as well as the marker.

A marker SHALL NOT be addressable as a work item. The guarantee is that the two
**route families are disjoint**, not that the two id spaces are: a marker route
SHALL read and write only the marker table, and a work-item route SHALL read and
write only the work-item tables. Creating a marker SHALL add no `work_item` row.
The disjointness SHALL be verified as a **reach** — no SQL statement issued by
any marker route names `work_item` — and not as a source-level import check on
the marker repository, which a read placed in the handler satisfies while
reading the table anyway (round-5 Sol review).

The id-space form of this rule was rejected as unsatisfiable, and the reason is
worth keeping (round-4 Sol review). Marker and work-item ids are independent text
primary keys and the client supplies the marker id, so a client may legitimately
submit a string equal to an existing work item's id — at which point "no marker
id resolves through the work-item routes" is false by construction, and a test
using distinct fixture ids passes only because no row anywhere holds the id it
asks for. Disjointness would have to be enforced by a shared allocator or a
cross-table check on every write, which buys nothing: the harm the rule guards
against is a marker reaching work-item code, and route disjointness forbids that
directly.

The client-supplied marker id SHALL be a syntactically valid UUID v4 and SHALL
be refused otherwise, with no row written.

The list SHALL be **totally** ordered, by `(date, created_at, id)`. `(date,
created_at)` alone ties for two markers created inside the same millisecond, and
a tie leaves the order free to change between reads of unchanged data.

Edit and delete SHALL follow the project's existing write permission. No
per-marker role SHALL be introduced.

A create or update that is refused SHALL answer with the project's refusal
envelope, naming which field failed and why, and SHALL NOT partially apply:
after a refused rename the marker SHALL still carry its old name.

The HTTP status and complete error body SHALL match the [mounted API cases](/apps/wbs/be-01/src/controller/calendar-marker.controller.db.test.ts). A marker miss names `markerId`. An absent project or a denied write has no field to correct. The [route binding](/libs/wbs/application/core/src/http/calendar-marker.routes.ts) uses the service’s refusal subject to distinguish those cases. A request naming another project’s marker receives the same response as an absent marker.

Names SHALL follow the [shared code-point limit](/libs/wbs/domain/domain/src/marker-name.ts). The API cases exercise the longest accepted label and the first rejected label with supplementary Unicode characters.

#### Scenario: deleting the project takes its markers

- **WHEN** a project with markers is deleted
- **THEN** no marker row for it remains, and the delete raises no constraint
  error

#### Scenario: every mutation broadcasts once

- **WHEN** a marker is created, renamed, recoloured and deleted
- **THEN** four `calendar_markers_changed` events are emitted, carrying no
  payload

#### Scenario: a reader cannot write a marker

- **WHEN** an actor with read-only access to the project submits a marker
- **THEN** the write is refused with the same status the project's other writes
  refuse with, and no row is written

#### Scenario: a second client sees the change without reloading

- **WHEN** two clients view one project and the first creates a marker on an
  **empty in-horizon date**
- **THEN** the second re-reads on `calendar_markers_changed` and shows the new
  chip without a reload

#### Scenario: one project's markers are invisible to another

- **WHEN** two projects each hold markers and one project's markers are listed
- **THEN** only that project's markers are returned, and a rename naming the
  other project's marker is refused with both rows unchanged

#### Scenario: a delete cannot reach across projects

- **WHEN** a delete on one project names a marker belonging to another project
- **THEN** it is refused as `not_found`, that marker's row survives, and the
  deleting project's own markers are unchanged

#### Scenario: the marker routes touch no work-item row

- **WHEN** a marker is created, renamed, recoloured and deleted
- **THEN** the `work_item` row count and contents are unchanged throughout, and
  the marker routes issue no query against a work-item table

#### Scenario: a malformed marker id is refused with no row written

- **WHEN** a create supplies a `markerId` that is not a valid UUID v4
- **THEN** it is refused naming the `markerId` field, and the marker count is
  unchanged

#### Scenario: same-millisecond markers keep one order

- **WHEN** two markers on one date are created against a fixed clock so their
  `created_at` values are equal, and the list is read twice
- **THEN** both reads return them in the same order, decided by id

#### Scenario: a refused rename changes nothing

- **WHEN** a rename is submitted with an empty name
- **THEN** it is refused with the field named, and the marker still carries its
  previous name
