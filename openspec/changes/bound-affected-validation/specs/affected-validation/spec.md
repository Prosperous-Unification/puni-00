## ADDED Requirements

### Requirement: Affected smoke checks

Development validation SHALL execute only affected targets explicitly tagged
`smoke`. Each test target SHALL have an explicit or inherited priority of
`p10`, `p20`, or `p30`. Smoke selection SHALL be independent of priority.
The smoke invocation SHALL have a five-minute execution deadline.

#### Scenario: Smoke and priority differ

- **WHEN** an affected target is tagged `p20` and `smoke` and another is
  tagged `p10` without `smoke`
- **THEN** development validation selects the `p20` target alone

### Requirement: Bounded affected final checks

A final check SHALL run the canonical test targets of affected projects with
a 30-minute execution deadline. A pinned host check SHALL use the committed
head and verified comparison and SHALL reject legacy candidates and missing
comparison history before dependency installation.

#### Scenario: A pinned gate cannot compare revisions

- **WHEN** the comparison is missing from the available Git history
- **THEN** the gate fails before dependency installation or Nx execution

#### Scenario: A worktree has unrelated projects

- **WHEN** completing the final check with a change affecting one project
- **THEN** Nx runs the complete test target of that project alone
