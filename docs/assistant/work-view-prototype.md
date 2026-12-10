# Work-view prototype

The [decision ticket](../../.scratch/twilight-structure/issues/06-everyday-work-view.md#answer) provisionally selected the work overview for personal use. The conversation-first and delivery-board layouts explore other ways to present the same records.

Run the [preview server](work-view-prototype.mjs) from the repository root.

```sh
bun docs/assistant/work-view-prototype.mjs
```

Open the [work overview](http://127.0.0.1:4387/prototype/work-view?variant=A). Use the bottom switcher to compare layouts. Names, messages, reports and interventions are simulated and last for the page session.

## Verification

2026-09-08: inspected all three layouts in local Chromium at 1480×1000 and
390×844. A one-off browser smoke exercised renaming, direct messaging and its
secretary copy, a tool-output search hit, the report dialog, URL-based variant
navigation and preserving arrow keys while typing. All passed with no page errors
or horizontal overflow. The initial search interaction closed its own dialog on
Enter; preventing that key's default activation fixed the observed failure.

Formatting and the server's ESLint check passed. The final restarted server
returned HTTP 200 with the current preview. No application build, full repository
gate, live-agent call, cloud-browser acceptance or deployment was run for this mock.

Screenshots: [overview](work-view-prototype-A.png),
[conversation](work-view-prototype-B.png), [delivery board](work-view-prototype-C.png).
