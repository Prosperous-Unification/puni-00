## ADDED Requirements

### Requirement: Challenge issued with the conversation

Before the first admitted OpenRouter operation, GET /conversation SHALL mint the [signed challenge](/apps/website/be-01/src/conversation/browser-check.ts) without writing a row. Otherwise it SHALL return `challenge: null`. The [wire contract](/libs/website/domain/contracts/src/browser-check.ts) owns its fields, 30-minute lifetime and normal/elevated difficulty. Elevate at half the site-day ceiling.

#### Scenario: Fresh conversation

- **WHEN** the owner reads `GET /conversation` before any Send with the paid provider configured
- **THEN** the response carries a challenge bound to its claim with `maxnumber` 200,000, and reading it again yields a different challenge

#### Scenario: Elevated difficulty

- **WHEN** today's site spend is $5.00 or more
- **THEN** a new challenge carries `maxnumber` 1,000,000

#### Scenario: No challenge after the first operation, in demo, or when disabled

- **WHEN** the conversation has an admitted operation, or the provider is `demo`, `disabled` or `paused`
- **THEN** `challenge` is null

### Requirement: Verified check gates the first paid operation

Before admission, the API SHALL validate the first paid solution against the [challenge verifier](/apps/website/be-01/src/conversation/browser-check.ts). Invalid shape, age, minting day, claim, signature or solution SHALL return 403 `challenge_invalid` without admission. Creating a paid conversation without verification SHALL return 428 `challenge_required` inside the transaction. Later operations, unknown-attempt retries, replays and demo pricing require no check.

#### Scenario: Correct solution

- **WHEN** the browser posts the initial operation with a solution to its own challenge
- **THEN** the operation is admitted and the fake provider receives the request

#### Scenario: Missing check

- **WHEN** the initial operation is posted with no `check` and the provider is paid
- **THEN** the API answers 428 `challenge_required`, no conversation row exists and the provider is not called

#### Scenario: Tampered or foreign solution

- **WHEN** the posted `number` does not hash to the challenge, the signature is altered, the salt carries another claim's prefix, the expiry has passed, or the minting day is two days old
- **THEN** the API answers 403 `challenge_invalid` before any admission

#### Scenario: Lowered difficulty is refused

- **WHEN** the client rewrites the salt with a smaller `maxnumber`
- **THEN** the signature no longer verifies and the API answers 403 `challenge_invalid`

#### Scenario: Later turns need no check

- **WHEN** the conversation has one completed operation and a second message is posted without `check`
- **THEN** it is admitted on the allowance alone

### Requirement: Invisible, accessible solving in the browser

Build SHALL pre-solve a fresh paid challenge in a Web Worker and send it with the initial operation. On expiry at Send, fetch again, announce “Checking your browser…” in a polite live region, solve and send. No interaction, image or audio is required. Unsupported solving, failure or either API check refusal SHALL show the unchecked manual brief. The browser, fixture and evaluation CLI share the [SHA-256 solver](/libs/website/domain/contracts/src/browser-check.ts).

#### Scenario: Pre-solved at Send

- **WHEN** a visitor loads Build, waits, and presses Send within 30 minutes
- **THEN** exactly one stream POST is made, it carries the solution, and no checking status was shown after Send

#### Scenario: Expired at Send

- **WHEN** the visitor presses Send 31 minutes after loading
- **THEN** Build shows the checking status, re-reads the conversation, posts once with a fresh solution, and the reply streams

#### Scenario: Solver unavailable

- **WHEN** the Worker constructor throws and the main-thread solve also fails
- **THEN** Build shows the manual path and makes no stream POST
