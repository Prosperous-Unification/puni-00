## ADDED Requirements

### Requirement: Lockout before password verification

Before Argon2id, POST /operator/session SHALL check source and account locks using the [failure limits and windows](/libs/website/adapters/store-sqlite/src/guardrail-store.ts). A lock returns 429 `login_locked` with Retry-After, reveals no scope and skips verification. Record failures in both scopes atomically and alert on an account lock. Success clears only the source row. Existing sessions survive.

#### Scenario: Sixth guess from one source

- **WHEN** one source has failed five times within 15 minutes and posts again, with the correct password
- **THEN** the API answers 429 `login_locked` with `Retry-After`, the fake verifier records no call, and no session is created

#### Scenario: Account lock across sources

- **WHEN** twenty failures within an hour arrive from twenty different sources
- **THEN** the next attempt from a fresh source answers 429 `login_locked`, a `guardrail_alert` row of kind `operator_locked` exists, and a session created before the lock still answers `GET /operator/session` 200

#### Scenario: Lock expires

- **WHEN** 15 minutes have passed since a source lock opened and the correct password is posted
- **THEN** the API answers 201, the source's failure row is deleted and the account's failure count is unchanged

#### Scenario: Failure window resets

- **WHEN** a source failed four times, then 16 minutes pass, then it fails once more
- **THEN** the source is not locked and its row shows one failure in a new window
