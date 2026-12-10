## ADDED Requirements

### Requirement: The work-item read answers in a stated order

`WorkItemRepository.listByProject` SHALL document and return work items in ascending ID order. Its query SHALL use the project/ID index. Sibling placement SHALL order equal positions by ID and distinct positions by position. [Repository regression](/libs/wbs/adapters/store-sqlite/src/work-item.db.test.ts)

#### Scenario: two reads of an unchanged project

- **WHEN** a project's work items are read twice with no write in between
- **THEN** both reads return identical rows in ascending `work_item.id` order

#### Scenario: siblings tied on position

- **WHEN** two siblings of one parent share a `position`, share a one-slot team pool, and the
  project is scheduled
- **THEN** the sibling with the lower `work_item.id` takes the slot first and the other waits,
  whichever order the two rows were inserted in

#### Scenario: siblings with distinct positions

- **WHEN** two siblings hold distinct `position` values
- **THEN** the schedule is byte-identical under either insertion order

#### Scenario: the ordered read is index-served

- **WHEN** `EXPLAIN QUERY PLAN` is taken over the ordered select on a migrated database
- **THEN** it reports a `SEARCH` using the `(project_id, id)` index, not a `SCAN` followed by a
  `USE TEMP B-TREE FOR ORDER BY`
