## ADDED Requirements

### Requirement: Global scratch cleanup has a scoped finite allowance

The shared scratch preload SHALL allow its global afterAll 30000 ms while retaining ordinary command-line test deadlines, synchronous privacy-preserving start/return markers and the existing removal/error policy.

#### Scenario: Loaded cleanup exceeds ordinary test allowance

- **WHEN** the actual removal path takes longer than a smaller child command-line test budget but less than the explicit hook allowance
- **THEN** both file fixtures are removed and the hook passes
- **AND** deleting only the explicit allowance makes that replay fail
- **AND** an ordinary hung test still fails at the command-line deadline

### Requirement: Remote execution has exactly eight fixed complete leaves

After immutable plan/head validation, CI SHALL partition canonical remote discovery into exactly eight complete disjoint leaves: core model, model continuation, the existing seven-source owner, the inherited23 source-restoration singleton, the policy8 singleton, the complete-activation39 singleton, the storage69 singleton and their exact complement. Logical ownership and canonical local/host execution SHALL remain unchanged.

#### Scenario: Fixed source owners retain exact membership

- **WHEN** the accepted source-restoration checkpoint is present
- **THEN** source retains exactly source-role-process.test.ts, source-inner-command.test.ts, source-inner-program.test.ts, source-inner-transport.test.ts, source-frontend-http.test.ts, source-frontend-profile.test.ts and source-readiness.test.ts
- **AND** source-restoration owns only `src/lib/dependency-source-restoration.test.ts`, policy restoration owns only `src/lib/dependency-participant-policy-restoration.test.ts`, while rest excludes both exact parents, the complete-activation and storage parents and the other nine fixed parents
- **AND** no prefix selector, alias or missing-file fallback changes coverage

#### Scenario: Discovery adds another canonical test

- **WHEN** Bun's unchanged canonical selection discovers an additional file, including a substring-filter collision
- **THEN** that file executes in the remainder and each model file executes only in its own singleton leaf
- **AND** union coverage equals canonical discovery with no overlap

#### Scenario: Execution contract or child is invalid

- **WHEN** configuration or overrides are unsupported, either required owner is absent, unreadable or aliased, or the actual child is empty or unsuccessful
- **THEN** every leaf refuses without a fresh successful execution receipt from the outer test run

### Requirement: All remote leaves retain gate obligations

All eight leaves SHALL retain provisioning, fixed phase/job bounds, source identity, fresh execution and distinct always-upload logs. Remainder SHALL own remote Caddy and static checks once. The required gate SHALL require all selected leaves to succeed and SHALL accept all skipped only when the validated plan explicitly excludes remote or selects docs.

#### Scenario: One leaf is missing or unsuccessful

- **WHEN** remote is selected and any leaf is absent, skipped, failed, cancelled, unknown or bound to another head
- **THEN** the gate refuses without cancelling the other leaf solely because its peer failed

#### Scenario: Model files share fixed fixture ports

- **WHEN** remote is selected
- **THEN** a closed seven-entry isolated-leaf matrix uses separate runners for core, continuation, source, source-restoration, participant-policy, complete-activation and storage, with fail-fast disabled and serial cases within each file
- **AND** each model allocation retains its existing 75-minute phase, 90-minute job and 30-second termination cleanup, with inherited child and parent bounds preserved and the explicit policy-only D465/M495/A505/P525 profile
- **AND** each partition has a distinct artifact and phase identity, and the required model aggregate succeeds only after all seven matrix jobs succeed

#### Scenario: Source runtime tooling is explicit

- **WHEN** any of the two isolated source or policy matrix members executes
- **THEN** it provisions CI Node 24.20.0 through the reviewed commit-pinned official setup action only for the three explicit source and policy partition identities
- **AND** every existing native namespace, production reserve and cleanup bound remains unchanged except the explicit policy-only model profile
- **AND** CI tooling does not establish source-image Node or whole-source native acceptance

### Requirement: Fixed source and policy parents preserve complete case ownership

The two actual wrappers and shared registration path SHALL bind an independent
frozen31 tuple oracle with exactly inherited23 and policy8 ownership, before
any fixture creation or child launch. Canonical full-model order SHALL remain
policy8 then inherited23, without prefix or caller-selected partitioning.

#### Scenario: Ownership or complete outer receipt is invalid

- **WHEN** a group is empty, duplicated, overlapping, incomplete, cross-assigned or renamed
- **THEN** actual registration refuses before peer/child launch
- **AND** each singleton must execute every assigned case in its one file. The [leaf tests](/tools/tool-git-hooks/src/hooks/ci-remote-tests.test.ts) exercise incomplete outer receipts and nested selection.
- **AND** nested exact-one child selection may filter the other30 cases without supplying the outer receipt

#### Scenario: Policy matrix membership or execution is omitted

- **WHEN** the actual parsed workflow lacks its fifth member, skips that member's execution step, or misroutes affected/full dispatch
- **THEN** the corresponding membership/step/dispatch consumer refuses
- **AND** the reducer separately refuses missing/skipped/failed/cancelled/unknown whole-matrix outcomes without claiming awareness of individual members
- **AND** immutable plan/head, distinct artifacts, exact Node identities and once-only remainder static/Caddy obligations remain required

### Requirement: Complete activation retains exact whole-parent execution

The complete-activation leaf SHALL own only the unchanged root-relative complete-dependency-exclusion.test.ts parent. Its noncached target SHALL retain canonical inputs, environment and dependency builds. Rest SHALL exclude that exact parent only, preserving complete disjoint canonical discovery and future collision coverage.

#### Scenario: Complete owner or receipt is invalid

- **WHEN** its required owner/target is absent, unreadable, aliased or malformed, or its outer receipt omits any assigned case, includes another file or records an unsuccessful case or outer selection
- **THEN** the actual consumer refuses, with owner/target admission failures before child launch
- **AND** nested summaries or a similarly named test outside the exact root path cannot supply complete39 ownership

#### Scenario: Sixth isolated member is omitted or misrouted

- **WHEN** parsed workflow lacks remote-complete-activation, omits execution, or affected/full dispatch routes it incorrectly
- **THEN** that consumer refuses
- **AND** the unchanged reducer requires a successful whole-matrix outcome
- **AND** execution retains distinct artifacts, original child/output custody and unchanged phase/job/termination bounds

### Requirement: Storage retains exact whole-parent execution

The storage leaf SHALL own only root-relative `src/lib/dependency-activation-storage.test.ts` as an unchanged whole parent. Its noncached target SHALL retain canonical inputs, environment and dependency builds. Rest SHALL exclude exactly that parent while retaining the separate raw-layout boundary tests and all canonical collisions. Canonical local/host discovery and every existing complete leaf obligation SHALL remain unchanged.

#### Scenario: Storage owner, target or complete receipt is invalid

- **WHEN** the required owner or target is absent, unreadable, aliased or malformed, or the fresh outer receipt fails the same singleton completeness check
- **THEN** the actual consumer refuses, with required owner/target refusal before child launch
- **AND** nested summaries, 42 syntactic callback sites, or same-basename/nested-path collisions cannot supply the storage receipt
- **AND** original child exit0 and both output stream settlements remain required

#### Scenario: Seventh isolated member is omitted or misrouted

- **WHEN** the parsed workflow lacks remote-storage, omits its selected execution, or affected/full dispatch routes it incorrectly
- **THEN** the corresponding actual definition or dispatch consumer refuses
- **AND** the unchanged reducer requires a successful whole-matrix outcome
- **AND** distinct artifacts, exact Node subset, once-only rest Caddy/static ownership and all original phase/job/termination bounds remain required
