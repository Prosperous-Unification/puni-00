## Render and editor regressions

The mounted plan and chart suites passed all 331 cases. The store passed all 12. Three isolated mutations passed the previous tests and failed the replacement checks.

| Injected change                                            | Observed failure                                                                        |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Subscribe row 030’s cells to pointer changes on other rows | Moving from 010 to 020 rendered 030’s cells, starting with `w3::drag` and `w3::number`. |
| Key row 030’s children on the pointed row                  | Moving the light remounted unrelated cells and exposed their keys.                      |
| Key the edited row’s children on its own light             | Returning to 010 replaced the focused textarea holding an uncommitted selection.        |

The regression checks every mounted body cell in the three-row fixture and the editor’s stored and draft values. The chart probe separately observes per-bar words and date marks. It does not count each kind of SVG primitive independently. [Mounted tests](/apps/wbs/fe-01/src/components/wbs/plan-chart-seam.test.tsx) · [Chart probe](/apps/wbs/fe-01/src/components/wbs/gantt-panel.test.tsx)

## Measurements

The September 28-row Chromium run recorded 73.9–121 ms per crossing before the change and 8.3–15.4 ms after warm-up. That timing benchmark and the full hosted gate were not repeated in this audit. [Original runs, faults and skipped checks](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/pointed-row-render-cost/verify.md)
