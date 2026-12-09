## ADDED Requirements

### Requirement: Plan-document step references use canonical sortable spelling

Export SHALL use the work-item read’s canonical step reference. Import SHALL derive node identity from the copied work-item and step IDs and ignore the display reference.

#### Scenario: Export and import preserve node identity

- **WHEN** a twelve-step plan makes a round trip with an obsolete display reference
- **THEN** step two exports as `010.s02-impl` and the copy has fresh [node identities](/apps/wbs/be-01/src/controller/plan-import-compatibility.controller.db.test.ts).
