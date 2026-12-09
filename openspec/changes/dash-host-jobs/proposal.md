## Why

Heavy runs on a gate host share a shell `flock`. On 2026-11-01 at 10:30 UTC h2puni ran
one gate with 11.7 of 15.6 GiB free while four runs had waited up to 2.4 hours.
WBS resource and capacity records omit those runs. Admission needs measured job envelopes
to decide whether runs fit together.

## What Changes

**A job catalogue** in the repository names every job type: entrypoint, envelope (cores, memory,
tmp disk, exclusive units such as a gate tree) and where it was measured. Twilight Burokrat
validates it; an uncatalogued type is refused.

**A host pool in Twilight Dash** replaces the lock on an enrolled host: Dash's managed-resource
ledger gains cores, memory and exclusive units; `twilight-dash ops job run` admits a host job
from it when its envelope fits, oldest first with a starvation barrier, runs it in its own cgroup
scope, keeps its peaks per run, and settles each reservation on terminal evidence. A calibration
run proposes an envelope; an audit names drift. The catalogue changes only through git.

**WBS reports** reserved capacity and each host job's resource use. Admission stays in Dash.

**Dash gains `ops job …`**, the first `ops` namespace; the wider split is its own change.

## Non-Goals

Cross-host scheduling; host jobs taking WBS claims; macOS and unenrolled hosts (they keep the
shell lock); CPU quotas; types whose containers run unbounded (serialised); billing.

## Constraints

- Admission is local: a gate must run while WBS is down.
- One mechanism per host: while any launcher still uses the shell lock, Dash holds it for every job.
- The declared envelope decides admission; a measurement only proposes.
- Every refusal ships a watched negative; the queue gets a model-based race test.

## Capabilities

### New Capabilities

- `host-jobs`: catalogue, pool, measured runs, calibration, audit, status, transition, projection.

### Modified Capabilities

These additions extend the unsynced `compute-providers` and `fifo-heavy-lock` changes.

- `compute-provider`: reserved units beside measured usage on the capacity report.
- `heavy-lock-queue`: one production entry that defers to the pool on an enrolled host.

## Domain Terms

Job type, Job envelope, Host job, Host pool, Calibration run, Envelope drift.

## Decisions Recorded

J1–J18 are provisional in [design](design.md). Dany owns J17.

## Impact

`infra/jobs/`, `twilight-dash` (`src/ops`), one Burokrat rule, `bin/heavy-lock-lib.sh` and its
five callers, the `gate_host` role, one WBS measure and chip state, two runbooks.

## Remote model timing trial

Remote model qualification can measure an optional bounded, private memory-backed scratch
filesystem. The trial records the medium and its memory cost. The gate, hosted CI, and
qualifications of storage and complete activation keep their existing filesystem paths.
