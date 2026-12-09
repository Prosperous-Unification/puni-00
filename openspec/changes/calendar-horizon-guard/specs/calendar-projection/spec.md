## ADDED Requirements

### Requirement: Plan calendar range is validated after placement

The system SHALL check the latest placed finish against the project start before projecting rows, across dependency, person and capacity placement. Preserve the per-estimate maximum.

#### Scenario: legal points form an unrepresentable plan

- **WHEN** placement overflows
- **THEN** GET returns 200, `calendar_range` and null dates on every row.

#### Scenario: nearby representable control

- **WHEN** placement fits
- **THEN** GET returns complete dates, including signed six-digit years. [Mounted read and recovery](/apps/wbs/be-01/src/controller/work-item.controller.test.ts)

### Requirement: Commands do not strand a plan outside calendar range

Commands SHALL validate the resulting plan inside their transaction.

#### Scenario: overflowing estimate is refused atomically

- **WHEN** a batch overflows
- **THEN** return 422 with `calendar_range`, command index and kind, and roll back all writes. [SQLite batch test](/apps/wbs/be-01/src/controller/step-allowance-edit.controller.db.test.ts)

#### Scenario: historical bad state is recoverable

- **WHEN** an edit restores representability
- **THEN** commit and return the restored dates on the next read.

### Requirement: Range failure is typed at the calendar boundary

Only calendar overflow SHALL produce `CalendarRangeError`.

#### Scenario: Date range is exceeded

- **WHEN** a valid offset exceeds the calendar
- **THEN** the error identifies the project start and workday offset. [Domain tests](/libs/wbs/domain/domain/src/workday.test.ts)
