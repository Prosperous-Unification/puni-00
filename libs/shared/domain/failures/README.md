# shared/failures

One framework-free reporting policy for every product and product-less tool:
`runtime:isomorphic`, `ring:domain`, `product:shared`. This library holds only
the limits, sensitive names, policy construction and reporting-loss behavior
that the three published reporting packages cannot decide for this repository.

Any project may import `@shared/failures`. The library does not own a logger,
process hook, network boundary, filesystem boundary or product-specific
exception catalogue.

## Files

- **`report-failure.ts`** — the report limits, sensitive property names,
  caller-owned secret policy and never-throw reporting wrapper.
- **`index.ts`** — the complete production surface.
- **`testing.ts`** — `@shared/failures/testing`, test-only: makes the report
  library throw so a test reaches the reporting-loss branch. Never imported by
  production code; it imports `bun:test`, so Vitest suites mock
  `application-exception` instead.

## Refusals

A caller passes only the secret values it owns, never a whole configuration,
request or environment object. A key rule hides a property value but not the
same text quoted in a message or stack, so caller-owned secrets also become
text-pattern rules.

The same policy redacts the public report, including values selected by an
exception kind's disclosure selector. Reporting itself can fail;
`reported: false` is a modelled loss of both reports, never a successful
operation.

## Landmines

- Reuse the limits and the caller-owned redaction policy across reports. The [policy and wrapper](src/report-failure.ts) define which settings apply to each audience.
- Key matching is case-insensitive because HTTP header names arrive with
  varying capitalisation.
- The report-size limit, `FAILURE_REPORT_MAX_BYTES`, bounds the diagnostic
  report only, context and reporting errors included. Truncation and
  omission markers are part of the report rather than a second JSON slicing
  pass.
- The [root fault-boundary browser case](../../../../apps/wbs/fe-01/e2e/fault-boundary.spec.ts) builds the application boundary and exercises its public report in Chromium.

## Test

```sh
bunx nx run shared-failures:test
```
