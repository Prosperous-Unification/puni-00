## 1. Record kinds in Burokrat's contracts

- [x] 1.1 Add [plan reference and progress receipt decoders](/apps/twilight-structure/twilight-burokrat/cli/src/contracts/navigator-records.test.ts).
- [x] 1.2 Pin [canonical record digests](/apps/twilight-structure/twilight-burokrat/cli/src/contracts/canonical.test.ts).

## 2. `twin plan-reference`

- [x] 2.1 Implement and test [plan-reference preparation](/apps/twilight-structure/twilight-navigator/cli/src/plan-reference.test.ts).
- [x] 2.2 Check [command dispatch and argument refusals](/apps/twilight-structure/twilight-navigator/cli/src/cli.test.ts).
- [x] 2.3 Document the preparation handoff to Dash.

## 3. `twin receipt-to-commands`

- [x] 3.1 Check [receipt conversion and WBS command payloads](/apps/twilight-structure/twilight-navigator/cli/src/receipt-to-commands.test.ts).
- [x] 3.2 Exercise the initial commands through the [Navigator entry point](/apps/twilight-structure/twilight-navigator/cli/src/cli.test.ts).

## 4. Acceptance

- [x] 4.1 Record observed commands and R5 proofs in `verify.md`: `twilight-navigator` test/lint/typecheck, Burokrat test/lint:source/typecheck, tool-devsync tests, Burokrat `check-indexes`, OpenSpec validation, Prettier.
- [ ] 4.2 Host gate on the exact head (orchestrator).
