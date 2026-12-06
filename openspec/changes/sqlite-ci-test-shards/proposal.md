## Why

Issue #996 recorded a 644-second SQLite test suite before the catalogue migration. Repairing repeated fixture migration reduced ordinary test setup. The expanded suite now has 4,652 cases including a paired performance benchmark and genuine migration and custody cases.

## What changes

Run a selected whole SQLite project on three independently required CI runners. Bun assigns whole files using versioned durations from a completed hosted run. Keep the benchmark and its paired samples together and preserve the canonical project test and release-level targets. Restore the earlier 60-minute job and 45-minute phase allowances for each leaf using the completed hosted baseline.
