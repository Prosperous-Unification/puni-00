# PUNI design system

Find the kit imported by the app's `styles.css`. Its design guide explains which primitives to use. The [glossary](CONTEXT.md) defines the shared terms.

## Principles

Choose colours by their role. Give each app one kit and introduce a new kit when the product needs a different visual language. Share a primitive only after two kits need the same implementation. Verify contrast in the browser on the surfaces where a control actually appears. [Kit ownership decision](../../../../docs/adr/0056-ui-kits-own-their-primitives.md)

## Vocabulary

Pair each surface with its foreground. Background is the page, card separates a panel from it, and popover floats above it. Reserve primary for the main action, secondary for a supporting action and destructive for an irreversible one. Muted quiets secondary content. Accent marks hover or selection.

Use border for surface hairlines, control-edge for a control's visible boundary and ring for keyboard focus. Input is the field hairline. Choose the body face for working text and the display face for headings. Radius sets a kit's corner scale. [Utility names and mappings](src/vocabulary.css) · [Brand constants and fonts](src/brand.css)

## Kits

- [`@ui/saas-01`](../ui-saas-01/DESIGN.md) serves the dense tables, toolbars and forms in WBS.
- `@ui/agency-site-01` is planned for the agency site's generous corners, display typography and gold accent.

## Designing screens

Explore a screen on the design board, settle it in a screen story and compose it from the app's kit. Add a variant with its story and explain when a designer should choose it. [Screen-design runbook](../../../../docs/runbook-screen-design.md) · [Catalogue contract](../../../../openspec/changes/design-system-foundation/specs/ui-catalogue/spec.md)
