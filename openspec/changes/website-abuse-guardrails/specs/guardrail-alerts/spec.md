## ADDED Requirements

### Requirement: Alerts are rows first, then an optional webhook

The API SHALL insert the unique `dedupe_key` before delivery. A duplicate does nothing. With no webhook, record `recorded`. With one, POST text/plain with a Title header once within 10 seconds and record `sent` or `failed` and the delivery time. Failure SHALL leave the triggering request intact. At startup refuse non-HTTPS URLs and disclose only whether delivery is configured.

#### Scenario: Webhook unset

- **WHEN** a pause opens with no webhook configured
- **THEN** the alert row has `delivery = 'recorded'` and no outbound request is made

#### Scenario: Webhook fails

- **WHEN** the fake webhook answers 500
- **THEN** the alert row has `delivery = 'failed'`, the visitor's request completes with its own typed answer, and the operator overview lists the failed alert

#### Scenario: Deduplicated

- **WHEN** the site spend crosses 50% twice in one UTC day because of a resumed pause
- **THEN** exactly one `site_spend_half` row exists for that day and the webhook received one message

### Requirement: Thresholds and in-memory flood counters

The API SHALL alert on half the site-day spend, opened pauses, operator locks and half/full site draft and proposal caps. Alert on 10 declined completions per UTC day. Count provider failures (5xx, timeout or non-refusal stream error) and window or lock refusals in memory. On reaching 5 failures in 10 minutes or 500 refusals in 60 minutes, write once per UTC hour for that kind. [Alert kinds](/apps/website/be-01/src/guardrail-alerts.ts)

#### Scenario: Provider failures

- **WHEN** the fake provider answers 502 five times within ten minutes
- **THEN** one `provider_failures` alert exists for that hour and a sixth failure writes no second row

#### Scenario: Rate-limit flood writes one row

- **WHEN** 500 requests are refused by windows within an hour
- **THEN** exactly one `rate_limited` row exists and no row was written per refusal

### Requirement: No personal data in alerts

Alert `detail` and webhook bodies SHALL contain only kinds, counts, UTC days or hours and micro-USD amounts. They SHALL NOT contain client addresses, source hashes, emails, claim material or any visitor or model text.

#### Scenario: Canary never appears

- **WHEN** a conversation containing a canary phrase, a proposal with a canary email and requests from a fixed address drive every alert kind
- **THEN** no `guardrail_alert.detail` and no fake-webhook body contains the phrase, the email, the address, its source hash or the claim
