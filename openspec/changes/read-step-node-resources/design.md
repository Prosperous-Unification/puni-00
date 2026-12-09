## Technical shape

Live reads and scheduling share the [resource resolver](/libs/wbs/domain/domain/src/node-resources.ts) so displayed constraints agree with the scheduler. Resolve from the complete captured tree before filtering a page. The [mounted tests](/apps/wbs/be-01/src/controller/step-node-resources.controller.db.test.ts) exercise isolated and shared reads. The [contract](specs/wbs-domain/spec.md) defines the wire and persistence boundaries.
