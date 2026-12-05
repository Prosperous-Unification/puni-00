## ADDED Requirements

### Requirement: Pull requests receive fast functional feedback

The fast PR check SHALL verify the checked-out PR synthetic merge identity and execute repository checks, named HTTP operations backed by SQLite and named Chromium workflows against the real WBS stack.

#### Scenario: A functional smoke check does not complete

- **WHEN** a required smoke case fails, is skipped, or cannot run
- **THEN** the fast PR check fails

### Requirement: Manual validation can run every affected module target

A manual complete affected run SHALL compare the supplied immutable ancestor SHA with the checked-out commit and execute complete required targets of the selected projects and applicable browser checks.

#### Scenario: A cumulative range contains several merged changes

- **GIVEN** a verified ancestor and a later candidate containing multiple merges
- **WHEN** the operator dispatches complete affected validation for that range
- **THEN** CI records the range and runs complete checks for the projects selected across it

#### Scenario: The boundary cannot be verified

- **WHEN** the affected base is missing, malformed, unreadable or outside the candidate ancestry
- **THEN** the affected run fails before starting the selected targets

### Requirement: CI priorities run at their defined cadence

Every CI event SHALL run the functional smoke cohort from p10. p10 SHALL provide the routine PR verdict after cutover. p20 SHALL run complete affected validation on demand. p30 SHALL run complete workspace validation daily and on demand.

#### Scenario: A scheduled full run has a smoke failure

- **WHEN** the scheduled p30 run executes on the default branch and p10 smoke fails
- **THEN** the full run fails

#### Scenario: A routine PR runs after cutover

- **WHEN** an ordinary pull request is updated after the p10 cutover
- **THEN** p10 runs and GitHub can admit the change using its required result

### Requirement: Full integration publishes a distinct release evidence result

A default-branch scheduled full run or explicit p30 dispatch SHALL publish an affirmative result for release evidence only after CI selects full mode and both the complete repository and browser reducers succeed on that run. A fixed title SHALL identify eligible full runs while pending or failed so readers can select the current execution before interpreting its verdict. Ordinary PR, push, or p20 runs SHALL NOT publish the affirmative full result.

#### Scenario: A partial run passes both applicable reducers

- **WHEN** p20 passes its affected repository targets and applicable browser checks
- **THEN** it publishes no affirmative full release evidence

#### Scenario: An ordinary main push compares its exact range

- **WHEN** main receives a push
- **THEN** p10 checks the corpus version against the immutable push-before SHA and its checked-out commit
