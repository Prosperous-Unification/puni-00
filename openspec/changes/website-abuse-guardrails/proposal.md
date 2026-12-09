# Website abuse guardrails

## Why

The anonymous paid conversation has a per-path minute window, an allowance and Argon2id. The $10 site ceiling resets daily. Drafts and proposals have no daily bound, half the routes have no window, the operator login allows 30 guesses a minute and nobody receives alerts. Dany asked for rate limiting and a session model first.

## What Changes

- **Request windows**: a general per-source window over every route beside the per-path windows; `Retry-After` on 429.
- **Daily caps**: per-source, per-email and site-wide UTC-day caps on drafts and proposal requests, durable in SQLite.
- **Operator login**: lockout per source and per account before the Argon2id verify, with an alert.
- **Browser check**: a self-hosted proof of work once per conversation before the first paid reply; invisible, no third party; the manual path stays free of it.
- **Inference pause**: at 80% of the site-day ceiling paid inference pauses until an operator resumes it; Build shows a paused state; operators can pause by hand.
- **Alerts**: spend, pause, lockout, cap and error alerts recorded durably, pushed to one webhook, free of personal data.

## Non-Goals

No CAPTCHA vendor, no accounts for chat, no account-path redesign, no edge limiter on the shared WBS Caddy, no metrics pipeline (k3s follow-up), no outbound email, no allowance changes.

## Constraints

Additive migration `009_guardrails` with `down.sql`; blue and green share one SQLite writer, so nothing per request writes a row. Every check needs a watched negative (R5). No prompt, email or address in logs or alerts. Public repository; Bun, Nx, the h2puni gate.

## Capabilities

### New Capabilities

- `request-windows`: general and per-path minute windows.
- `daily-caps`: durable UTC-day caps.
- `operator-login-lockout`: lockout before verification.
- `browser-check`: proof of work before the first paid reply.
- `inference-pause`: persisted pause, visible to visitors.
- `guardrail-alerts`: durable alerts, optional webhook.

### Modified Capabilities

None in `openspec/specs/`; superseded lines of the unarchived `anonymous-conversation` delta are named in `design.md`.

## Domain Terms

Request window; Daily cap; Login lockout; Browser check; Inference pause; Guardrail alert.

## Decisions Recorded

- [ADR 0040](/docs/adr/0040-bot-deterrence-is-a-self-hosted-proof-of-work.md)

## Impact

`apps/website/{be-01,fe-01}`, `libs/website/*` (migration 009, `@noble/hashes`), `docs/website/*`; private: Home form copy, `GUARDRAIL_WEBHOOK_URL`, k3s Traefik follow-up.
