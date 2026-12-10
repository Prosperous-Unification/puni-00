# Directory

<!-- module-index {"schemaVersion":1,"moduleId":"module.frontend.directory","memberships":[{"kind":"path","path":"contract.ts"},{"kind":"path","path":"directory.resource.test.ts"},{"kind":"path","path":"directory.resource.ts"},{"kind":"path","path":"fake-directory-api.ts"},{"kind":"path","path":"tsconfig.json"}],"relationshipSelectors":[],"applicableChecks":["check.fe-01.typecheck-module"],"inapplicableSections":[{"section":"relationships","reason":"No committed relationship extractor is pointed at this directory yet; externalConsumers names every production file outside the module that imports it, found by resolving imports on the planning date."},{"section":"invariants","reason":"The newest-read rule, the write runner and withdrawal are documented on createDirectory; none spans more than one file of this module."}],"externalConsumers":{"kind":"declared","memberships":[{"kind":"path","path":"apps/wbs/fe-01/src/modules/directory-management/contract.ts"},{"kind":"path","path":"apps/wbs/fe-01/src/modules/directory-management/directory-management.feature.ts"},{"kind":"path","path":"apps/wbs/fe-01/src/modules/directory-management/module.ts"}],"knowledgeLimit":"Only production importers are declared; test suites and the fixtures under apps/wbs/fe-01/src/testing that import this module are not tracked here."}} -->

The account-wide directory this deployment holds: its people, teams, tags, services and work item
types, the rule for which read may install, and the one way a change to it is run.

A resource-service. It is plain TypeScript and imports no React, which is rule F1 of the code
organization design in `docs/superpowers/specs/2026-09-19-code-organization-design.md`, and it
exposes the one store contract in `apps/wbs/fe-01/src/modules/store.ts`, which is rule F2.

## What it owns

- The five vocabularies as one snapshot, replaced only when something in it moved.
- The newest-read rule: three call sites fire a read, none gated on the others, and only the
  newest may install what it fetched.
- The write runner: raise busy, clear the problem, run the change, turn a throw into a refusal in
  the directory's own words, refetch either way, lower busy.
- Which route each of the five kinds renames and removes through.
- Pointing at a replacement client without losing what it already holds.
- Withdrawal: built with its owner's `isActiveReader`, it sends nothing and shows nothing new once
  that answers no, so a signed-out or replaced session's directory keeps what it held.

## What it does not own

Any gesture. Which several operations make up one thing a person does belongs to the
directory-management feature-service beside it, and the page talks only to that. Nothing here is
optimistic, and nothing here opens a socket.

## Relationships

The [directory-management module](../directory-management/module.ts) registers this resource as private.

## Checks

[Resource cases](directory.resource.test.ts) cover competing reads and mutations. The [mounted page](../../components/directory/directory-page.test.tsx) exercises the user workflow.
