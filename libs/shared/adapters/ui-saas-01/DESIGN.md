# SaaS kit `@ui/saas-01`

Use the kit for WBS application chrome. Editable table cells have their own interaction and geometry. [Core principles](../ui-core-01/DESIGN.md) · [Public API](src/index.ts)

## Values

Review a shift to brand gold by eye. When changing fonts, check the WBS table’s column widths. Verify 3:1 contrast on outlined controls against their page, card and hover backgrounds. [Palette and layer values](src/theme.css) · [Palette checks](src/theme.test.ts) · [Painted control edges](../../../../apps/wbs/fe-01/e2e/control-edge.spec.ts)

## Scales

Use small type for working controls, base size for prose, quiet extra-small type for counts and larger titles for cards and dialogs. Use the shared control heights on mobile administration forms. [Control helpers](src/control.ts)

## Button

Give a surface one filled primary action. Choose destructive for an irreversible action, outline for an unpressed toggle, secondary for a supporting action and ghost for toolbar or menu commands. Give icon-only buttons an accessible name. Style navigation anchors with the merged button classes. Set `type="button"` on form actions that should leave the form open. [Variants, sizes and states](src/button.tsx)

## Card

Use a card for a distinct panel such as a sign-in form. Avoid nesting cards or using them as grid cells. Keep title levels in the page's heading sequence. [Parts and title levels](src/card.tsx)

## Input

Use Input for single-line entry in chrome. Let the containing layout choose the field width. Set `aria-invalid` for a validation failure and give every field an accessible name. [Field states](src/input.tsx)

## Label

Give fields a visible name. Nest the control inside its label or associate a separate label with `htmlFor`. [Label](src/label.tsx)

## Modal

Use a modal when the user must finish or dismiss an interaction before returning to the page. Choose a sheet for a side or bottom panel. Give it a title, hold the host's page-level shortcuts while it is open and provide one clear dismissal action. A toast or hover card can carry nonblocking information. [Dialog and sheet behavior](src/modal.tsx)

Run `bunx nx run shared-ui-saas-01:storybook` to examine focus, pressed and disabled states in both palettes.
