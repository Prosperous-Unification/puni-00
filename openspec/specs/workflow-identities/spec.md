# Workflow identities Specification

## Purpose

Stable workflow-run construction and exact private persistence.

## Requirements

### Requirement: New workflow runs have stable generated identities

Workflow-run construction SHALL generate one random UUID and one revision-zero Run
record from work package, work-item, manifest and retry-budget inputs. Retrying persistence
or recovering that same run MUST reuse its retained ID. Existing store ports SHALL
continue to accept the complete currently admitted opaque-ID domain.

#### Scenario: Persist the same generated run twice

- **WHEN** the current owner submits the same generated run twice
- **THEN** the second call returns the retained run. Reopening preserves its ID and content.

### Requirement: Private persistence preserves every admitted identity

SQLite SHALL preserve each admitted ID as its exact sequence of UTF-16 code units and preserve domain ordering. Raw identity keys use canonical JSON strings. Digests, tuple keys, records and artifacts retain their encodings.

#### Scenario: Unicode and literal escape identities remain distinct

- **WHEN** a store creates, retries and reopens IDs containing lone surrogates, replacement characters, literal escape text, NUL or astral characters
- **THEN** each retains its own record and references.

#### Scenario: Noncanonical or mismatched trusted keys refuse

- **WHEN** a physical key has a noncanonical spelling or disagrees with its logical record
- **THEN** Public read or open refuses corrupt state.

### Requirement: Format transition preserves genuine predecessor state

Explicit format4-to-format5 upgrade SHALL validate the predecessor and atomically publish a parallel keyed family. Preserve relationships, payloads, predecessor tables and migration bytes. Fence existing format4 writers. Ordinary open SHALL never upgrade.

#### Scenario: Populated predecessor upgrades atomically

- **WHEN** a populated format4 store is upgraded and reopened
- **THEN** records, order, constraints and predecessor tables survive. Previously opened format4 writers refuse.

#### Scenario: Corrupt predecessor or late transition failure

- **WHEN** predecessor validation or successor population fails
- **THEN** the original contents and format identity survive.

### Requirement: Downgrade refuses to discard new-format work

Unused format5 downgrade SHALL restore format4 and remove only successor structures. Both the API and transactional down SQL SHALL refuse after semantic use or with an absent or corrupt usage marker.

#### Scenario: Unused transition round trip

- **WHEN** an upgraded store is downgraded before its first format5 semantic write
- **THEN** Format4 history, payloads and identity match the predecessor.

#### Scenario: Unused downgrade preserves a later observed clock

- **WHEN** duplicate or refused operations advance the clock before unused downgrade
- **THEN** downgrade retains the greatest observation and preserves the execution ledger, history and payloads.

#### Scenario: New-format use prevents destructive downgrade

- **WHEN** a format5 store commits a semantic mutation
- **THEN** API and direct SQL downgrade both refuse and preserve the work.
