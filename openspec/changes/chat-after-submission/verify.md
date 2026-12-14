# Verification

Bun tests ran with `env -u CLAUDECODE` because 13 repository tests fail only under `CLAUDECODE=1`.

## Tests written first

- Store: `submitted-conversation.test.ts` failed 6 of 6 before the store change, with no `findConversationDraft` and `draft_unavailable` after submission. `funnel-store.test.ts` gained the open-after-submission from-chat case.
- API: `conversation.test.ts` gained `a scoped chat continues on the same draft after submission and the operator sees follow-ups`, which covers entry, the conversation view, follow-up streaming, the v12 hint and context, `409 draft_submitted`, replay of the original receipt, and operator follow-ups.
- Build: `conversation-harness.test.tsx` covers the recorded request, the reload and exhaustion after submit. `build-contract.test.ts` covers the submission boundary, `start-over.test.tsx` covers the reload without Start over, and `submission-follow-ups.test.tsx` covers the inbox list. `response-promise.test.ts` covers W11.

## R5 proofs

Each fault was injected with `fault.py`, which edits the file, runs the named test and restores the file. The named test failed each time. The `Proof:` comments beside each check name the same faults.

[Recorded verification (faults, 24 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/chat-after-submission/verify.md?plain=1#L15-L40)

## Commands

- `env -u CLAUDECODE NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx --no-install nx run-many -t test,lint,typecheck,build -p website-fe-01 website-be-01 website-store-sqlite website-contracts --parallel=1 --output-style=static`: contracts 92, store 287 and be-01 577 tests passed with 0 failures. Lint, typecheck and build passed for those three projects. The fe-01 typecheck in that run raced a concurrent edit and failed on a missing import, so fe-01 was rerun.
- The same command with `-p website-fe-01` then passed test (196 pass, 0 fail), lint, typecheck and build, together with the 4 tasks it depends on.
- `bunx --no-install openspec validate --all --json` checked 357 items and all passed. `openspec validate chat-after-submission --strict` reported the change valid.
- Not run: the full monorepo gate and CI-only checks (secrets scan, migration lint). This change adds no migration.

## Browser

- A scratch Playwright walk-through ran against the local fixture stack: `conversation-api.mjs`, a Vite build and `vite preview` on 4292, and the built private site on 4392 with its origins rewritten. At 390 and 1440 px it submitted from the scoped chat and saw the in-thread confirmation, with no Chat more and no Start over. It sent a follow-up, got the fixture's acknowledgement and reloaded. The confirmation stayed between the pre-submission turns and the follow-up, with no horizontal overflow and no page errors. The screenshots were reviewed by eye.
- `browser/request-editor.mjs` passed all four cases on this branch and on the pre-change commit.
- `browser/scoping.mjs` fails at line 128 (`Keep exploring` at the final email step) both on this branch and on the pre-change commit `18049c792`. The cause is the inherited declutter final step, not this change, and it was left unchanged.
- `browser/screens.mjs` was not run because it needs both fixture stacks. Its W11 check now calls `findResponseTimePromise`, which is covered by the unit test above, and `bun build` resolved the new import.
