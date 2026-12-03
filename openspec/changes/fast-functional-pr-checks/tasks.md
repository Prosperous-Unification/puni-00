## 1. Fast functional feedback

- [x] Prove the actual workflow requires named HTTP/SQLite and Chromium smoke cases and fails on missing or failed checks. Run the smoke against the real stack and record elapsed time.
- [x] Cover formatting, secrets, migration SQL and OpenSpec through existing repository validators.

## 2. Complete affected validation

- [x] Prove invalid, absent, mismatched and non-ancestor affected boundaries fail before running Nx. Confirm a range spanning multiple changes reaches all selected projects with whole-module targets.
- [x] Route applicable browser shards through the same validated range and retain complete repository dispatch. Hosted integration execution is tracked in rollout.

## 3. Rollout

- [ ] Obtain Astra review, prove hosted results and qualify the fast check before changing branch requirements. Verify rerun, rollback and manually triggered affected evidence.

## 4. Priority cadence

- [x] Run p10 functional smoke at every workflow entry point, with a distinct smoke result.
- [x] Connect p20 manual whole-module checks and schedule daily p30 full workspace checks.
- [ ] Stage and verify the routine p10-only cutover and preserve manual full validation.
