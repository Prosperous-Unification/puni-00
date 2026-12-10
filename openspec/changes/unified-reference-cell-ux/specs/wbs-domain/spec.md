## ADDED Requirements

### Requirement: Directory-backed reference sets share one cell interaction

Teams, Tags and Services MUST share the [reference-set editor](/apps/wbs/fe-01/src/components/wbs/reference-set-field.tsx)
while retaining separate directories and write adapters. Chips show the row's own set. With no own
members the table and phone MUST show inherited context once, and adding an own value MUST replace
the inherited reading. Returning the own set to empty reveals inheritance.

The resting table MUST fit one line and mark clipping. Entering the editor MUST make every own member
reachable. Removing a chip MUST leave its hit target in place through the click. The
[browser suite](/apps/wbs/fe-01/e2e/reference-cells.spec.ts) checks geometry, actions and persistence.

#### Scenario: the three directory-backed cells speak one interaction language

- **GIVEN** a row with Teams, Tags and Services columns visible
- **WHEN** a pointer or keyboard user enters each cell
- **THEN** each cell MUST expose the leading add control, search and compact chips in the same order
- **AND** each control MUST name its dimension and work item unambiguously

#### Scenario: a directory-backed value is created and selected

- **GIVEN** a name absent from the selected dimension's directory
- **WHEN** the user takes that dimension's Add line
- **THEN** the directory entry MUST be created idempotently and added to the row's own set
- **AND** no other dimension MUST change

#### Scenario: a crowded cell rests on one line and opens to every member

- **GIVEN** a 120px cell whose row states three members
- **WHEN** the cell rests, and then the search box is entered
- **THEN** the resting cell MUST stand no taller than the same cell with no members
- **AND** its add control and first chip MUST remain unclipped, with the clipped line marked
- **AND** entering the box MUST bring every chip into reach

#### Scenario: a chip is removed from the resting line

- **GIVEN** a resting cell whose row states several members
- **WHEN** a chip's remove control is pressed and released
- **THEN** that member MUST be removed and the removal MUST survive a reload
- **AND** the press MUST NOT move the control out from under the pointer

#### Scenario: an inherited set is drawn once per surface

- **GIVEN** a row whose own set is empty and whose ancestor states one
- **WHEN** the table cell and the phone sheet are read
- **THEN** the cell MUST say the inherited set only in its search box's placeholder
- **AND** the sheet MUST say it only in its `Inherited:` line

#### Scenario: removing the final own member reveals inheritance

- **GIVEN** a row with an inherited set and one member in its own set
- **WHEN** that own chip is removed
- **THEN** the own set MUST become empty
- **AND** the ancestor's whole set MUST be shown as inherited context

### Requirement: A work item's own team set is writable and schedules as a set

`teamIds` MUST replace the complete own set. An omitted field leaves it intact, and an empty set
reveals inheritance. The [PATCH cases](/apps/wbs/be-01/src/controller/work-item.controller.test.ts)
check validation, mixed legacy and set requests, and the stable scalar projection. Later whole-set
writes win. Revisions guard undo and redo. The [restore cases](/apps/wbs/be-01/src/service/undo.db.test.ts)
cover all memberships and older singleton payloads.

Capacity MUST be reserved jointly across the effective teams' sized pools. An unsized team remains
a label. The [joint-pool tests](/libs/wbs/domain/domain/src/schedule-joint-capacity.test.ts) check joint
fit, width clamping and blocking attribution. The
[single-pool replay](/apps/wbs/be-01/src/service/capacity-migration-identity.db.test.ts) checks preserved dates,
float and blocking facts.

#### Scenario: a second own team is added without replacement

- **GIVEN** a row whose own team set is `Platform`
- **WHEN** `Design` is added from the Teams cell
- **THEN** the patch MUST write both `Platform` and `Design`
- **AND** reload MUST return both as removable chips

#### Scenario: one own team is removed without disturbing siblings

- **GIVEN** a row whose own team set is `Platform`, `Design` and `QA`
- **WHEN** the `Design` chip is removed
- **THEN** the patch MUST write `Platform` and `QA`
- **AND** neither surviving member MUST be replaced by an inherited set

#### Scenario: a later full-set write wins without partial state

- **GIVEN** two clients read the same own team set
- **WHEN** each sends a different whole replacement and the second lands last
- **THEN** the second complete set MUST be stored with its stable scalar projection
- **AND** stale undo MUST remain subject to the existing revision refusal

#### Scenario: structural restoration preserves every team

- **GIVEN** a work item with more than one own team
- **WHEN** it is duplicated or restored by delete undo and redo
- **THEN** every own team membership MUST survive
- **AND** an older singleton restore payload MUST remain readable

#### Scenario: a parent set is inherited whole and an own set overrides whole

- **GIVEN** a parent stating `Platform` and `Design`, and a child with no own teams
- **WHEN** the child is read and then given `QA`
- **THEN** it MUST first inherit both parent teams
- **AND** after the write its effective set MUST be `QA` alone

#### Scenario: several capacity pools find a joint window

- **GIVEN** work on two teams whose pools become free at different instants
- **WHEN** the schedule is computed
- **THEN** the work MUST start at the first instant both pools can hold its whole duration
- **AND** its blocking set MUST include every reservation that moved the joint search

#### Scenario: one-team scheduling is unchanged

- **GIVEN** a corpus in which every effective team set has at most one member
- **WHEN** the multi-pool scheduler and current single-pool scheduler are compared
- **THEN** every date, float, blocking set and event-visit claim MUST remain equal

### Requirement: Dependency overflow is pointer-reachable without blocking the page

The full dependency list MUST remain reachable from the cell and its accessible description.
Hovering one chip or card entry MUST highlight that dependency alone. Returning to the owner widens
the highlight, and leaving clears it. Row targets MUST be reachable across passive padding, which
remains click-through. Rows MUST add no tab stop.

The [dependency card](/apps/wbs/fe-01/src/components/wbs/depends-card.tsx) owns pointer state.
The [browser hover tests](/apps/wbs/fe-01/e2e/hover-cards.spec.ts) check travel, tint and hit-testing.

#### Scenario: the third dependency is reachable and narrows the tint

- **GIVEN** a cell with at least three dependencies and the full card open
- **WHEN** the pointer travels from the cell onto the third card row
- **THEN** the card MUST stay open
- **AND** only the third dependency's work-item row and card line MUST be tinted

#### Scenario: passive padding does not break owner-to-row travel

- **GIVEN** passive padding separates the owner edge from the first dependency row target
- **WHEN** the pointer crosses that padding on its way to a dependency row
- **THEN** the card MUST remain mounted until the row target is reached
- **AND** the padding MUST remain transparent to clicks

#### Scenario: leaving one card row but remaining in the owner widens again

- **GIVEN** one card row has narrowed the highlight
- **WHEN** the pointer returns to the owner cell without leaving its boundary
- **THEN** every dependency row MUST be highlighted again

#### Scenario: empty overlay space does not intercept a click

- **GIVEN** the card overlaps an actionable cell below it
- **WHEN** the user clicks card space outside every dependency row target
- **THEN** the underlying cell action MUST receive the click

#### Scenario: keyboard users retain one full-list path

- **GIVEN** the Depends-on combobox has stored dependencies
- **WHEN** it receives focus
- **THEN** its accessible description MUST name the complete list
- **AND** card rows MUST NOT enter the sequential tab order

### Requirement: Reference-set editing has phone, theme and persistence parity

At 390×844 the four reference fields MUST remain editable through sheets. The
[desktop and phone cases](/apps/wbs/fe-01/e2e/reference-cells.spec.ts) check that own values, inherited
context and all reachable members survive reload and work in both palettes.

A phone choice or creation MUST await an accepted write before closing, including when the covering
read fails. Refusal leaves the draft in place. Removal keeps the sheet open. The
[sheet cases](/apps/wbs/fe-01/src/components/wbs/reference-set-field.test.tsx) check outcomes and
suppression of repeated pending submissions.

#### Scenario: a phone edits every reference-set kind and reloads

- **GIVEN** a 390×844 plan with all four fields visible
- **WHEN** a user adds and removes a member in each sheet and reloads
- **THEN** every landed own set MUST reappear exactly
- **AND** inherited context MUST remain context rather than copied storage

#### Scenario: three values remain readable in both palettes

- **GIVEN** three own values in each directory-backed set and three dependencies
- **WHEN** desktop and phone render in light and dark themes
- **THEN** every value MUST have a reachable full-list or sheet path
- **AND** no control MUST use the browser's native grey button face
