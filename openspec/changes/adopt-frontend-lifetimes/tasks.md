# Tasks

- [x] 1. [Serialize acquisition, withdrawal and retirement.](/apps/wbs/fe-01/src/runtime/lifetime-slot.test.ts)
- [x] 2. [Seal preference storage inside its module.](/apps/wbs/fe-01/src/modules/preferences/module.test.ts)
- [x] 3. [Expose application services through the runtime.](/apps/wbs/fe-01/src/runtime/application-runtime.test.ts)
- [x] 4. [Own the React root and revoke withdrawn handles.](/apps/wbs/fe-01/src/runtime/application-bootstrap.test.tsx)
- [x] 5. [Join page hide and persisted restoration.](/apps/wbs/fe-01/src/runtime/application-bootstrap.model.test.tsx)
- [x] 6. [Scope the directory and project owner to the session.](/apps/wbs/fe-01/src/runtime/session-runtime.test.ts)
- [x] 7. [Retire the project and session on local logout.](/apps/wbs/fe-01/src/runtime/session-exit.model.test.ts)
- [x] 8. [Deliver plan state and presence through project stores.](/apps/wbs/fe-01/src/modules/plan-feed/delivered-plan-store.model.test.ts)
- [x] 9. [Bind project reads and commands to their routes.](/apps/wbs/fe-01/src/modules/work-package/composition.test.ts)
- [x] 10. [Dispose the selected project and its saved-plan watch.](/apps/wbs/fe-01/src/runtime/work-package-runtime.test.ts)
- [x] 11. [Replace the entire project across selection and route changes.](/apps/wbs/fe-01/src/components/wbs/work-package-replacement.test.tsx)
- [x] 12. [Check module types, index membership and external consumers.](/tools/tool-devsync/src/frontend-module-graph.test.ts)
- [x] 13. [Check delivery imports and the remaining permitted routes.](/apps/wbs/fe-01/src/delivery-boundaries.test.ts)
- [x] 14. [Join the departing session before application shutdown.](/apps/wbs/fe-01/src/runtime/retirement-join.test.ts)

The [original task record](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/adopt-frontend-lifetimes/tasks.md) contains the staged rollout, interim exceptions and WBS handovers. The [verification journal](verify.md) records the observed faults and checks.
