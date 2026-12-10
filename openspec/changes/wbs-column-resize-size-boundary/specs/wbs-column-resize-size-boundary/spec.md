## ADDED Requirements

### Requirement: Column resizing has a bounded source owner

The documented resize API and callback factory SHALL live in `column-resize.tsx` and remain available through `use-plan-layout.tsx`. WBS lint limits both files.

#### Scenario: Existing callers use the extracted component

- **WHEN** the table imports its existing resize exports from `use-plan-layout.tsx`
- **THEN** the component SHALL retain accessibility, styles and identity, and selected F7 findings SHALL omit the oversized hook source

### Requirement: Extraction preserves the pointer gesture

The handle SHALL capture its pointer, measure an unresolved Name width once and clamp from that initial width. A missing header throws. Hook state and callback storage stay with their original owners.

#### Scenario: Matching and foreign pointer events

- **WHEN** a captured pointer moves several times with foreign moves and releases interleaved
- **THEN** only matching moves SHALL change width, and only the matching release SHALL commit once

#### Scenario: Gesture cancellation

- **WHEN** a started gesture is cancelled
- **THEN** it SHALL abandon without commit and ignore subsequent moves and releases
