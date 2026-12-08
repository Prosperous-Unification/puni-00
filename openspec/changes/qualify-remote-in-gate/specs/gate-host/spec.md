## ADDED Requirements

### Requirement: Remote coverage in a qualified host gate

A gate that selects Remote qualification SHALL run all seven canonical isolated Remote leaves,
Remote rest, and its Caddy acceptance through the existing admitted gate. It SHALL retain the
same checkout, host job identity, resource ownership, and deadline through terminal settlement.

#### Scenario: The admitted gate provisions the Remote subtree

- **WHEN** the selected protected Dash installation confirms the original scope leader and opens
  the admitted gate
- **THEN** the original helper provisions the bounded Remote subtree inside that scope before
  spawning eligible isolated work
- **AND** Dash measures the admitted root and identifies the original helper at final sampling

#### Scenario: A scope or keeper cannot be proved

- **WHEN** the requested scope identity or limits differ, cancellation prevents admission, or the
  helper disappears before final observation while another process remains
- **THEN** the qualified gate fails and its selected scope remains owned until settlement

#### Scenario: The complete qualified route settles

- **WHEN** the exact checkout produces all seven distinct worker receipts and the successful
  rest and Caddy outcomes with their required builds already completed for that checkout
- **THEN** Remote coverage is accepted only if the full gate settles within its existing runtime
  and resource envelope

#### Scenario: Required coverage or time is missing

- **WHEN** any worker receipt, required build, rest outcome, or Caddy outcome is missing,
  repeated, stale, or unsuccessful, or the complete gate exceeds the envelope
- **THEN** the gate cannot publish success for the qualified route

#### Scenario: An admitted worker exceeds the standalone timeout

- **WHEN** a Remote worker remains active inside the exact admitted gate and Dash has not reached the gate deadline
- **THEN** the worker continues until its own test outcome, cancellation, or the admitted deadline
- **AND** standalone qualification retains its worker timeout

#### Scenario: A worker process fails or a cgroup remains populated

- **WHEN** a Remote worker exits unsuccessfully or a successful process exit leaves its cgroup populated
- **THEN** the gate fails and records the process exit status and signal or the surviving cgroup condition before cleanup
