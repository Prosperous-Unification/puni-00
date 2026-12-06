## ADDED Requirements

### Requirement: Descriptor-bound owned configuration loading

Fleet SSH SHALL open each transport JSON and known_hosts input without following a final-component symlink, validate that opened descriptor as a regular file owned by the current process user with no group or other permission bits, and read bytes only from that validated descriptor. It SHALL close the descriptor on success and failure. Unreadable or non-regular inputs SHALL retain the input-specific typed unreadable refusal; ownership or mode violations SHALL produce insecure-permissions.

#### Scenario: Absent or unreadable input

- **WHEN** either input is absent, non-regular, or fails during descriptor reading
- **THEN** loading returns its typed unreadable refusal and closes any descriptor it opened

#### Scenario: Symlink input

- **WHEN** either input's final path component is a symlink to otherwise valid owner-only content
- **THEN** loading refuses it before parsing that content

#### Scenario: Foreign-owned or shared input

- **WHEN** the opened file belongs to another user or grants group or other permissions
- **THEN** loading refuses it before reading its bytes

#### Scenario: Path replaced after validation

- **WHEN** the input path is replaced after descriptor validation but before the read
- **THEN** loading reads the validated file through its original descriptor and does not reopen the replacement

### Requirement: Jump ignores operator SSH configuration

Fleet SSH SHALL render explicit -F none in the inner jump SSH invocation while retaining its strict host-key and batch options.

#### Scenario: Jump in every SSH consumer

- **WHEN** discovery variables, API-forward arguments or remote-command arguments include a jump
- **THEN** that ProxyCommand invokes SSH with -F none, reviewed known_hosts, strict host-key checking and batch mode
