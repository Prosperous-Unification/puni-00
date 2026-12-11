## Decisions

Each plan owns one pointed-row store. Row shells subscribe to whether their own work item is lit. This keeps editor lifetime independent of pointer movement. The Gantt band and label rail follow the same resolved row. The chart’s layout, marks and bar words can remain stable across crossings. [Store](/apps/wbs/fe-01/src/components/wbs/pointed-row-store.ts) · [Table](/apps/wbs/fe-01/src/components/wbs/wbs-table.tsx) · [Chart](/apps/wbs/fe-01/src/components/wbs/gantt-panel.tsx)

The mounted test checks cell identities during a crossing. The chart test observes both per-bar readings during initial render before checking that they stay quiet. The original 28-row Chromium measurements explain why this path received its own regression tests. [Mounted test](/apps/wbs/fe-01/src/components/wbs/plan-chart-seam.test.tsx) · [Chart test](/apps/wbs/fe-01/src/components/wbs/gantt-panel.test.tsx) · [Measurements](verify.md)
