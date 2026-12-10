# saved-plans Specification

## Purpose

Preserve the dependency history and schedule captured with a saved plan so later comparisons can distinguish historical and current evidence.

## Requirements

### Requirement: Saved plans capture readiness and hold

New saved-plan inputs SHALL capture each work item’s `readiness` and `hold`, using input schema 9
for ordinary captures and schema 10 for dependency-aware captures. The historical schema-3-to-4
upgrade populated both fields with `null` and produced the same schedule as its schema-3 input.
The later schema-8-to-9 upgrade adds the measure defaults and preserves the original stored bytes.
A saved plan’s schedule SHALL exclude held work exactly as the working plan does. Comparing
two saved plans SHALL report readiness and hold changes per work item.

#### Scenario: an old saved plan reads with nothing held

- **GIVEN** a saved plan stored at input schema version 3
- **WHEN** the historical schema-3-to-4 upgrade reads it
- **THEN** the schema-4 input has every readiness and hold `null`, and its schedule equals
  the one computed from the schema-3 body

#### Scenario: a comparison names a hold

- **GIVEN** two saved plans differing only in one leaf's hold
- **WHEN** they are compared
- **THEN** the difference names that leaf and its hold before and after

### Requirement: Saved plans retain typed dependency history

A saved plan SHALL capture each typed relationship's stable ID, endpoint scopes, step IDs, step codes, work-item numbers and FS type with the tree and work-package step identities needed to interpret it. Historical reads SHALL display that captured meaning after live edits to steps, parentage or relationships. Saved plans remain immutable inspection records; this change SHALL NOT introduce restoration of a saved plan into the live work package.

#### Scenario: Later step reorder does not reinterpret history

- **GIVEN** a saved plan with a dependency on a named step
- **WHEN** live work package steps are reordered and the saved plan is read
- **THEN** the saved dependency still points to the captured step identity

#### Scenario: Later relationship edit does not rewrite history

- **GIVEN** a saved FS relationship
- **WHEN** its live counterpart is changed or removed
- **THEN** the saved plan still displays its captured FS endpoints

### Requirement: Saved and current schedules preserve capture mode

In isolated mode, saved-plan capture and comparison against `current` SHALL release the
coherent read snapshot before scheduling over the detached captured values. Scheduling SHALL
NOT hold the isolated capture's database read transaction open.

In shared mode only, capture and comparison against `current` SHALL keep one dedicated read-only
snapshot open through authorization, work package rank, assignments, influencer and target inputs,
optimized-cache selection and non-admitting rank-ordered scheduling. The target schedule and
captured evidence SHALL detach by value before the snapshot connection closes. No generation,
solver slot, queue entry or event SHALL be written by this snapshot read. Saved-plan body hashing,
serialization, quota checks and persistence SHALL occur after the snapshot closes.

The saved target schedule SHALL remain immutable historical display evidence after influencers
are edited or deleted. Captured target inputs alone SHALL NOT be presented as sufficient to
replay that shared schedule; this requirement introduces no durable upstream history or booking ledger.
The same existing absent-schedule policy SHALL apply to save and `current` comparison.

#### Scenario: isolated scheduling releases the snapshot

- **GIVEN** an isolated work package is saved or compared against `current`
- **WHEN** scheduling starts over its captured values
- **THEN** the capture read snapshot is already closed

#### Scenario: shared capture selects one coherent chain

- **GIVEN** a shared work package has ranked influencers whose displayed bookings move its dates
- **WHEN** it is saved or compared against `current` while an influencer changes
- **THEN** its inputs and selected schedule reflect one snapshot of the chain, with no solver admission

#### Scenario: shared history survives influencer deletion

- **GIVEN** a shared work package's target schedule was saved
- **WHEN** an influencer is edited or deleted
- **THEN** the saved target schedule bytes remain unchanged
