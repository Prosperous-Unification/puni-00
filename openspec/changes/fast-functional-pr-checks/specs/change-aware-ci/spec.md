## ADDED Requirements

### Requirement: Pull requests receive fast functional feedback

The fast PR check SHALL verify the checked-out PR synthetic merge identity and execute repository checks. Its selected smoke targets SHALL run the named HTTP operations backed by SQLite, named Chromium workflows against the real WBS stack, critical Step contracts, or MCP client refresh cases assigned to those targets.

#### Scenario: A functional smoke check does not complete

- **WHEN** a required smoke case fails, is skipped, or cannot run
- **THEN** the fast PR check fails

#### Scenario: A Step contract source is missing, empty, or skipped

- **WHEN** the Step target runs its two named contract files
- **THEN** both files SHALL appear in JUnit with at least one case from each and every reported case passing

#### Scenario: The ordinary Chromium fixture retains state

- **GIVEN** the ordinary Chromium runner supplies a fresh private SQLite fixture directory
- **WHEN** its subprocess settles and the runner cannot prove the database, WAL, SHM and fixture state directory are gone
- **THEN** smoke fails before accepting the Chromium cases and retains the fixture directory for diagnosis

### Requirement: Ordinary Browser runners verify fixture release

Ordinary Nx e2e and Dash Browser runs SHALL give each invocation its own private fixture directory and require release of the database, WAL, SHM and private state directory after subprocess settlement. Only a missing path counts as released. A retained entry or unconfirmed directory identity SHALL fail the invocation and preserve the fixture directory. Dash SHALL refuse to publish current evidence if fixture release fails, and preserve both a case failure and a fixture release failure when both occur. A cleanly released failing case SHALL continue to publish reconciled failing evidence.

#### Scenario: The runner observes retained ordinary fixture state

- **GIVEN** Playwright settles after an ordinary Browser invocation
- **WHEN** the fixture still contains a database path or private state entry
- **THEN** the runner fails and retains the directory, and Dash writes no current publication
- **AND** Dash retains a case failure if a Browser case also failed

#### Scenario: An ordinary runner is interrupted before accepting the result

- **GIVEN** an ordinary Playwright subprocess or its fixture verification is still active
- **WHEN** the runner receives an interrupt
- **THEN** the runner refuses success and preserves any previously observed failure
- **AND** it joins the active Playwright subprocess before inspecting fixture release, or retains the fixture when settlement cannot be confirmed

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

Every CI event SHALL produce a p10 verdict. PRs, main pushes and merge groups SHALL run only p10 targets affected by their validated comparison. Manual p20 SHALL validate its immutable comparison and execute every p10 target as an integration prerequisite. Scheduled and manual p30 runs SHALL run every p10 target. p10 SHALL provide the routine PR verdict after cutover. p20 SHALL run complete affected validation on demand. p30 SHALL run complete workspace validation daily and on demand.

#### Scenario: No smoke target is affected

- **WHEN** Nx finds no affected p10 target over a verified routine comparison, including a documentation-only change
- **THEN** the required p10 result fails and reports that no smoke target was affected

#### Scenario: A comparison changes MCP client refresh or its persistence contract

- **WHEN** the verified comparison affects the MCP client refresh target, including its session requirement or verification record
- **THEN** p10 runs the existing OAuth renewal and refused-refresh cases and requires both named cases to pass exactly once

#### Scenario: A comparison changes the Remote scripts project

- **WHEN** a routine comparison changes only a Remote observer model
- **THEN** Nx selects the Remote exec smoke, which requires each of the five named real subprocess cases for incomplete framing, stdout bound, stderr bound, stderr refusal and hard abort to pass exactly once

#### Scenario: A comparison changes the host-job catalogue

- **WHEN** the comparison changes the repository's host-job catalogue
- **THEN** p10 selects its catalogue smoke, validates it with the production parser,
  and requires the measured gate entry to retain its gate-tree reservation

#### Scenario: A comparison changes the Performance selection environment

- **WHEN** a routine comparison affects the Devsync Performance smoke target
- **THEN** p10 runs the existing selection environment case with a private temporary root and requires the named case to pass exactly once

#### Scenario: A comparison affects the Kubernetes schema smoke

- **WHEN** a routine comparison affects Kubernetes schema deployment or changes a WBS migration file
- **THEN** p10 requires the named catalogue seed and exact-set rollback cases to pass exactly once against the checked-in SQL

#### Scenario: A comparison removes or renames a path

- **WHEN** a comparison includes a deletion or rename and the candidate graph cannot prove the former consumers
- **THEN** p10 executes the full inventory, including when another changed path independently selects a narrower cohort

#### Scenario: The checkout omits a configured smoke target

- **WHEN** the target inventory cannot be verified against the candidate Nx graph
- **THEN** selection fails before reporting a smoke verdict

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
