## ADDED Requirements

### Requirement: General request window over every route

Before store reads or per-path checks, the API SHALL apply fixed one-minute windows to every route except GET /health: 120 requests per hashed source and 3,000 globally. A refusal by any window charges none and returns 429 `rate_limited` with whole seconds remaining in Retry-After. An unknown client address SHALL return 400 `source_unavailable` without using a shared key.

#### Scenario: Windowless route is bounded

- **WHEN** one source has made 120 requests in the current minute, counting `GET /conversation`, `GET /entry` and `OPTIONS` preflights
- **THEN** its next `GET /conversation` answers 429 `rate_limited` with `Retry-After`, no store query runs for it, and another source's `GET /conversation` is admitted

#### Scenario: Global backstop

- **WHEN** 3,000 requests from distinct sources were admitted in the current minute
- **THEN** the 3,001st request from a new source answers 429 and the first source's request in the next minute is admitted

#### Scenario: Health is exempt

- **WHEN** the gateway's health probe calls `GET /health` without `X-Forwarded-For` while `TRUSTED_PROXY_HOPS=1`
- **THEN** it answers 200 and no window counts it

### Requirement: Minute windows live in memory, longer counts in rows

Minute windows SHALL be held in process memory and swept each minute; they SHALL NOT be written per request. Every count that spans more than a minute (daily caps, login lockouts, the inference pause, alert dedupe) SHALL be a SQLite row written inside the transaction that creates the counted thing, so blue and green agree.

#### Scenario: Restart loses at most one minute

- **WHEN** a source is refused by a minute window and the API process restarts on the same database
- **THEN** the source's next request in the new process is admitted while its daily caps and any lockout read from the database still apply
