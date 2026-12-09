# Designing a screen with Claude Design

Use the kit in Git for tokens, primitives and stories. Explore a feature on its Claude Design board. The accepted screen lives in Storybook and the running app. [Design vocabulary](../libs/shared/adapters/ui-core-01/CONTEXT.md) · [Kit catalogue](../libs/shared/adapters/ui-core-01/DESIGN.md)

## Before the first screen

Dany runs `/design-sync` from the kit directory and reviews the upload plan before granting ongoing write access. Select the product's `PUNI <kit>` project. Require zero bad or thin cards from the provider's render check and fix failed stories in the kit. The foundation verification records the first upload as outstanding. [Sync configuration and its provenance](../libs/shared/adapters/ui-saas-01/.design-sync/README.md) · [Verification](../openspec/changes/design-system-foundation/verify.md)

## Designing a screen

1. Write the OpenSpec intent with the purpose, non-goals and loading, empty, error and happy states. Treat an initial sketch, Figma frame or HTML as input to the brief.
2. Draft the screen from the kit's cards on a feature board in both palettes and at phone width. Dany reviews the intent and comments on the frames. Record the selected frame link under Impact, along with the decisions about layout, primitives and states.
3. Add any missing shape to the kit in the same PR, with a story and design guidance. Dany approves the re-sync. Build the accepted screen as a story over frozen fixtures, then implement it in the app. For WBS's runtime-dependent plan table, cover empty and error states in the story and review the happy path in the app.
4. Attach a screenshot of each state to the PR. Dany reviews the dev deployment on desktop and phone in both palettes. The SaaS catalogue suite renders the button stories and checks their variants, sizes, pressed and disabled states. [Catalogue test](../libs/shared/adapters/ui-saas-01/src/stories.test.ts)

## A new product or a new look: a new kit

Choose a separate kit when the product needs its own visual language. Core owns vocabulary and brand constants. Start from the [SaaS kit](../libs/shared/adapters/ui-saas-01/README.md) and connect its alias and theme through the adopting app's build, test and TypeScript configurations. [Kit ownership](adr/0056-ui-kits-own-their-primitives.md) · [WBS alias check](../apps/wbs/fe-01/vite-config.test.ts)

Register the manifest for devsync restart and workspace discovery. Declare shipped fonts and images in both policies, update committed target facts for changed test inputs, and record an ADR if the decision warrants one. Run `tool-devsync:test` and Burokrat's `pilot-policy` and `committed-target-facts` suites before the host gate. [Restart inputs](../tools/tool-devsync/src/sync.ts) · [Workspace inventory](../tools/tool-devsync/src/workspace-projects.test.ts) · [Wiki policy](wiki-policy/policy.json) · [Code organization policy](code-organization/rule-policy.json)

Add the kit to the [core catalogue](../libs/shared/adapters/ui-core-01/DESIGN.md) and sync its cards to its own project. Keep hand-tuned card previews under `.design-sync/previews/`. Record “kit changed, synced” on PRs that change the kit.

## Limits to know

Keep release approval independent of canvas availability or quota. For Figma handoff, the recorded fallback is standalone HTML imported with a plugin. Rebuild accepted designs from the kit. Confirm the provider's current sync destination and export options before handoff. [Original integration assumptions](../openspec/changes/design-system-foundation/design.md)
