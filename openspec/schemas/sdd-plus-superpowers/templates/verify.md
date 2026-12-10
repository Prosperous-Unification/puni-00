# Verification Report

**Change**: `<change-name>`
**Verified at**: `YYYY-MM-DD HH:mm`
**Verifier**: `<who / which agent>`

---

## 1. Structural Validation

| Command | Outcome | Failing item and issues |
| ------- | ------- | ----------------------- |

## 2. Task Completion (`tasks.md`)

**Tracking availability, total and remaining**:

**Incomplete tasks** (if any):

| Task | Reason incomplete | Blocks archive? |
| ---- | ----------------- | --------------- |
| —    | —                 | —               |

---

## 3. Delta Spec Sync State

For each capability directory under `openspec/changes/<name>/specs/`,
compare against `openspec/specs/<capability>/spec.md`:

| Capability | Sync status                | Note |
| ---------- | -------------------------- | ---- |
| —          | ✓ synced / ✗ pending / N/A | —    |

---

## 4. Design / Specs Coherence Spot Check

Sample-compare whether `design.md` decisions are reflected in
`specs/*.md` Requirements and Scenarios:

| Sample | design description | specs counterpart | Gap |
| ------ | ------------------ | ----------------- | --- |
| —      | —                  | —                 | —   |

**Drift warnings** (non-blocking):

- <if any, list them; otherwise write "none">

---

## 5. Implementation Signal

- [ ] No unstaged files in worktree
- [ ] All relevant commits pushed

**Commit range** (if known): `<from-sha>..<to-sha>`

---

## Failure proofs

| Check | Fault injected | Test observing failure | Restored outcome |
| ----- | -------------- | ---------------------- | ---------------- |

## Overall Decision

- [ ] ✅ PASS — proceed to finishing-a-development-branch and archive
- [ ] ⚠️ PASS WITH WARNINGS — proceed but note: `<explanation>`
- [ ] ❌ FAIL — return to failing artifact, fix, then re-run verify

**Next step**:

<describe the next action>
