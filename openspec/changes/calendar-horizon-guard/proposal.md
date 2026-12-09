# Calendar horizon guard

## Why

Individually valid estimates can place a project beyond the last representable day. Operators need to read and repair such projects.

## What Changes

Check the placed schedule before committing and expose its range state on reads. [Contract](specs/calendar-projection/spec.md)

## Non-goals

Preserve authored estimate limits and scheduler arithmetic. Project dates use the ECMAScript calendar.
