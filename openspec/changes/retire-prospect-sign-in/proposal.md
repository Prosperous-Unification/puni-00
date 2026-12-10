# Retire prospect sign-in

## Why

The funnel has two conversation designs: the anonymous, claim-bound `/conversation*` that is live
since 2026-10-07, and an account-owned `/chat*` and `/concept*` path behind prospect OIDC and a
demo sign-in that no deployment could reach, because no OIDC client was ever provisioned. Every
guardrail since then was built twice, and the unreachable path still holds a known lock-up on
unsettled usage. ADR 0039 (2026-10-11 amendment, batch 10 decision D1) removes the second design.
WBS 060.05.1 part 2, 080.24.08 (one stream pump) and the scope side of 080.24.06 (one accounting
rule) close with this change.

## What Changes

- **API**: Retired session, chat and concept routes return 404 without writes. See the exact [route and startup contracts](specs/funnel-scope/spec.md). The draft claim alone authorizes `/draft`, `/entry`, `/brief`, `/intakes` and `/proposals`.
- **Startup**: Reject every `OIDC_*` setting, including empty values, and name the settings to remove.
- **Code**: one stream pump with one caller; the store loses every account writer
  (`submitAccount`, the account chat, concept, session, OIDC and `provider_call` writers and the
  account reservation); the inference pause trips only inside `admitConversationOperation`; the
  concept preview UI and the unused `@ai-sdk/react` and `@assistant-ui/*` dependencies go.

## Non-Goals

No migration and no dropped table: the account tables stay (blue and green share SQLite; additive
migrations), retention still covers their rows, and the site-day spend still sums
`provider_call` until it is confirmed empty on the deployed database. No change to
`/conversation*`, the manual brief, the operator routes or `DEMO_AUTH`'s name. No private-repo
change (slice S5 drops the `OIDC_*` keys from the secret allowlist).

## Constraints

Removals only in `server.ts`, so a parallel `GET /operator/funnel` merges cleanly. Every retired
route answers exactly like an unknown route. Each new or changed check has a watched negative
(R5). Public repository; Bun and Nx; the h2puni gate.

## Capabilities

### New Capabilities

- `funnel-scope`: exactly one conversation API, the retired routes' 404, and the startup refusal
  of `OIDC_*` settings.

### Modified Capabilities

The active guardrail and Build deltas now omit prospect sign-out, OIDC windows and Google sign-in.
The claim-bound conversation settles unknown usage at the ceiling. The scope slice (S1)
updated the `puni-website-funnel` delta.

## Domain Terms

Legacy account rows: `prospect_*`, `software_request`, `chat_*`, `provider_call` and
`request_concept_preview` rows written before this change; read by retention and the site-day sum,
written by nothing.
