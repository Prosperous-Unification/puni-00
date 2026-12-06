## ADDED Requirements

### Requirement: Closed explicit trial selection

The restoration fixture SHALL use the existing default timing when PUNI_SOURCE_RESTORATION_PROFILE is absent. It SHALL accept only source-qualification-trial-v1 as an explicit trial request, and SHALL refuse all other present values before peer or activation fixture creation. Selection SHALL be immutable for the process lifetime and SHALL not infer authorization or host calibration.

#### Scenario: Default remains unchanged

- **WHEN** no selector is supplied, including on a slow or unknown host
- **THEN** inherited operation/model/abort/parent bounds remain 300/300/310/320 seconds and policy bounds remain 465/495/505/525 seconds

#### Scenario: Explicit source trial

- **WHEN** an owning private qualification invocation supplies the exact selector
- **THEN** inherited bounds become 465/495/505/525 seconds and policy bounds stay at 465/495/505/525 seconds

#### Scenario: Malformed request

- **WHEN** the selector is empty, unknown or whitespace-modified
- **THEN** registration and direct fixture entry refuse before any peer or activation factory

### Requirement: Pinned original child timing

The parent SHALL propagate its original selected profile to the fixed child even if ambient environment changes during peer acquisition. It SHALL preserve original child exit, null signal, both EOF joins and safe retirement checks.

#### Scenario: Ambient substitution

- **WHEN** peer acquisition changes the ambient selector
- **THEN** the original child still receives the parent's selected profile and declared model budget

### Requirement: Preserve operation deadline origins

Inherited preparation SHALL derive its one deadline at the existing later fixture-local capture point using the selected operation duration. Policy preparation SHALL retain its original pre-fixture deadline. No phase SHALL renew an operation deadline or change product deadline checks.

#### Scenario: Source preparation consumes trial duration

- **WHEN** fixture setup completes under the explicit trial
- **THEN** original preparation receives one 465-second deadline captured at the existing fixture-local point

#### Scenario: Policy setup consumes its original budget

- **WHEN** setup takes time before policy preparation
- **THEN** the original 465-second deadline is forwarded with less remaining time
