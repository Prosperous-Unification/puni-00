## ADDED Requirements

### Requirement: SS and FF writes require compatible rollout and rollback

Enable SS/FF writes only after every serving reader accepts them. The [production swap](/tools/tool-remote-scripts/src/swap.test.ts) SHALL refuse an incompatible binary while either type is stored. Check independently of migration rollback and provide a manual recovery command or lossless conversion.

#### Scenario: An incompatible rollback is refused

- **GIVEN** a stored FF relationship before migration
- **WHEN** the production swap attempts to return to an FS-only binary
- **THEN** the swap refuses before serving that binary and reports the recovery action

#### Scenario: A relationship written during the swap is detected

- **GIVEN** the outgoing colour writes FF after the pre-migration check
- **WHEN** the outgoing colour has stopped
- **THEN** the swap checks again, fails before commit, and reports the type, count, and recovery action

#### Scenario: Compatible rollout enables writes

- **GIVEN** every serving reader accepts SS and FF
- **WHEN** the write gate is enabled
- **THEN** new SS/FF relationships may be stored
