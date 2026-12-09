# U1 Estimate cell at rest: the result is the main reading, the trio recedes

The September batch changed how the result and its three estimates appear in a resting cell. A later decision keeps a single estimate visible. The original OpenSpec checklist still has open items. [Batch results](RESULTS.md#what-landed) · [Single-estimate decision](../../../../openspec/changes/archive/2026-11-21-keep-single-estimate-visible/tasks.md) · [Original checklist](../../../../openspec/changes/archive/2026-11-21-estimate-cell-at-rest/tasks.md) · [Component tests](../../../../apps/wbs/fe-01/src/components/wbs/plan-estimates.test.tsx) · [Browser tests](../../../../apps/wbs/fe-01/e2e/plan-table-review.spec.ts)

## 13. Finding for a separate work item

On September 20 the authors measured a staffed cell showing the 20/24/30 estimates and a fractional result in Chromium at 1400 × 900 after blur. The last column records hidden width in pixels, measured as `scrollWidth - clientWidth`. [Original setup and measurements](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-20-batch-2/u1-estimate-cell-at-rest.md?plain=1#L1777-L1822) · [Follow-up on clipping](../2026-09-21-batch-3/u2-staffed-cell-clipping.md)

| Tree             | Cell reads | `<td>` | Trio box | Result  | `clipped` |
| ---------------- | ---------- | ------ | -------- | ------- | --------- |
| unchanged `main` | `· 24.3`   | 104px  | 31.42px  | 25.58px | **28**    |
| with U1's change | `24.3`     | 104px  | 30.69px  | 25.31px | **16**    |
