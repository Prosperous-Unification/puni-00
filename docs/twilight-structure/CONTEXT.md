# Twilight Structure

This context describes the factory that develops and delivers software in `puni-00`. See [names and boundaries](names.md).

## Language

**Release bundle**:
The complete set of immutable product artifacts delivered together as one release,
including every tier required by that product.
_Avoid_: A single image tag as a release

**Release qualification**:
The evidence that a product's selected artifacts and their dependency closure satisfy that product's release requirements.
_Avoid_: A whole-repository gate as every product's release prerequisite

**Release preflight**:
The source and custody evidence authorizing a product build to begin before its release qualification is complete.
_Avoid_: A passing release or completed validation

**Repository gate**:
The verification of a complete repository revision across its projects for repository integration.
_Avoid_: Product release qualification

**Image protection**:
An owned obligation to retain an image and everything needed to retrieve it for
an environment, a rollback, a recovery or unfinished factory work.
_Avoid_: Running images as the complete retention set

**Prosperous Unification**:
The company that owns the product, the tool suite and this monorepo. Short form PUNI.
_Avoid_: Vesper Shipyards as a company name

**Vesper Shipyards**:
The code name of the customer-facing product: the software factory service that builds and
delivers software for clients, running on Twilight Structure.
_Avoid_: Twilight, the factory, as a product name

**Twilight Structure**:
The suite of tools the product runs on: Twilight Navigator, Twilight Dash and Twilight
Burokrat. Short form twist; it named the factory service itself until
[2026-09-19](names.md#what-changed).
_Avoid_: Using it for the product or for the execution runtime

**PUNI Navigator**:
The human-facing planning tool of the suite: it turns a person's request into code structure
and a plan for execution.
_Avoid_: Twilight Navigator, twin, planner, secretary

**PUNI Dash**:
The execution tool of the suite: it runs, builds, tests, deploys, generates code and operates
environments.
_Avoid_: Twilight Dash, twid, Twilight Structure, control plane, as the tool's name

**PUNI Burokrat**:
The rules tool of the suite, a reusable toolkit for module knowledge, review evidence and trusted
repository admission that supports [Radical Modularity](../../CONTEXT.md#architecture): it judges
whether an artifact conforms, from a Git revision and recorded evidence alone, and holds templates
and structure.
_Avoid_: Twilight Burokrat, twib, Tool Wiki, tool-wiki, wiki CLI, LLM wiki (as the product name)

**Personal phase**:
The first product phase, intended for Dany's own use of the assistant and
software factory.
_Avoid_: M1, delivery stage

**Customer phase**:
The subsequent product phase, intended for potential customers of the system.
_Avoid_: M2, delivery stage

**Branch dev**:
A development environment assigned to a feature branch, available alongside devs
for other branches, including long-running branches.
_Avoid_: Staging, worker workspace

**Dev-main**:
The development environment that continuously tracks main.
_Avoid_: Staging, production

**Staging**:
The environment kept as close to production as practical for final testing
before a change merges to main.
_Avoid_: Dev-main, branch dev

**Environment**:
A stable, addressable deployment target with an owner, lifecycle and separately
recorded desired and observed source or artifact.
_Avoid_: Workspace, branch, URL; not the WBS [Environment](../../CONTEXT.md#deployment), one
`WBS_ENV` copy of the three tiers

**Environment observation**:
An adapter's attributed reading of the source or artifact actually served, health
and time, distinct from the desired deployment and a successful command exit.
_Avoid_: Deployment request, agent report

**Staging candidate**:
An integration candidate composed with current accepted main and bound to the
immutable artifact, staging deployment and automated/manual reports that accept it.
_Avoid_: Feature branch, latest build

**Work request**:
A requested software outcome that enters the factory's discovery process.
It precedes the specifications and work plan needed to deliver that outcome.

**Work plan**:
The decomposition of specified work into tasks, dependencies, resource needs,
and decisions about which work can usefully proceed in parallel.

**Client repository**:
The client's monorepo containing its software projects and the knowledge,
requirements, and plans used to develop them. `puni-00` is the first such consumer.
_Avoid_: WBS project, tenant database

**Repository template**:
The versioned common structure and delivery conventions instantiated by client
repositories and evolved through the same workflow in `puni-00`.
_Avoid_: Golden fork, copied setup

**Planning revision**:
An identified, complete version of a repository's accepted work plan.
_Avoid_: Current files, workflow checkpoint

**Planning task**:
A stable unit of planned work that remains identifiable across display-number
changes, moves, and archival.
_Avoid_: Session, Backlog number

**Workflow definition**:
The versioned description of how a work request proceeds through stages and
which obligations govern that work.
_Avoid_: Prompt chain, work plan

**Repository floor revision**:
An immutable named set of delivery activities, hooks, approvals, commands and
evidence that a workflow run pins and no lower scope can remove.
_Avoid_: Delivery profile, current policy

**Workflow run**:
One attempt to carry a work request through a particular workflow definition.
_Avoid_: Session, project

**Stage**:
A delivery boundary with a purpose, prerequisites, and a completion decision.
_Avoid_: Step (a WBS term), agent

**Activity**:
A bounded piece of work within a stage, performed by a person, agent, or tool.
_Avoid_: Stage, session

**Assumption**:
A provisional answer used to advance work, with an owner and a condition that
requires revisiting it. It is neither an observed fact nor a person's approval.

**Execution envelope**:
A person's authorization of a specified outcome and the bounded execution choices
permitted to deliver it, with spending limits, quality obligations and expiry.
_Avoid_: Profile, unlimited autonomy

**Deliverable**:
An independently assessable part of a work request with its own contract,
dependencies and acceptance evidence.
_Avoid_: Agent session, file assignment

**Integration candidate**:
An identified composition of deliverables and their source basis submitted for
combined verification and acceptance.
_Avoid_: Completed branch, individual green

**Approval**:
An authorized person's decision about an identified action and the exact material
that decision covers; it remains bounded by current authority.
_Avoid_: Verdict, checkbox

**Finding**:
A reviewer's attributed concern, linked to the material reviewed and its eventual
disposition.

**Verdict**:
A judge's attributed assessment of findings against a stated rubric.
_Avoid_: Approval

**Evidence**:
An attributable observation about identified work, sufficient to inspect the
claim it supports and the circumstances in which it was observed.
_Avoid_: Assertion, progress

**Browser sweep**:
A scheduled pass through manual test scenarios on an identified development
environment using a cloud browser, with a report of the deployment observed.
_Avoid_: Playwright run, heartbeat

**Interactive browser report**:
A registered verifier's result derived from captured browser steps and assertions
while an agent or operator drives a manual procedure; the driver's prose is not a
passing result.
_Avoid_: Agent claim, Playwright report

**Capacity pool**:
A bounded supply of an execution resource shared by competing activities.
_Avoid_: Budget, availability

**Host pool**:
The capacity pool of one host, in cores, memory, tmp disk and named exclusive units, that
Twilight Dash's managed-resource ledger on that host admits host jobs and worktrees against.
_Avoid_: Heavy lock, host lock, slot

**Job type**:
A catalogued kind of heavy run, named in the repository that defines it with its entrypoint and
its job envelope.
_Avoid_: Lane, task, workload

**Job envelope**:
The resource vector a job type reserves from a host pool: cores, memory, tmp disk and the
exclusive units it needs, with the provenance of those numbers.
_Avoid_: Limit, quota, requirement

**Host job**:
One admitted run of a job type on one host: a resource use measured in its own cgroup scope,
whose reservations settle each on their own terminal evidence.
_Avoid_: Lock holder, ticket, lane

**Calibration run**:
A host job admitted with the whole host pool so that its measurements describe the job type
alone; it proposes an envelope and never writes one.
_Avoid_: Diagnostic, benchmark, dry run

**Envelope drift**:
The audit's finding that a job type's declared envelope and its measured history disagree:
an overrun, waste, an expired estimate or incomplete attribution.
_Avoid_: Violation, anomaly

**Budget**:
The authorized consumption policy for one run, containing warning targets and
hard caps for its accounted resources.
_Avoid_: Estimate, capacity

**Knowledge claim**:
A sourced statement retained for future work, with an explicit status and an
owning context.
_Avoid_: Requirement, instruction

**Focus brief**:
A compact view of the current outcome, next action, decisions, and stopping point
that helps someone start or resume work.
_Avoid_: Work plan, reduced workflow, focus view

**Focus profile**:
A person's preference to be shown focus briefs; it changes presentation only.
_Avoid_: Diagnosis, mode, stage

**Rubric**:
The versioned criteria a judge applies to findings.
_Avoid_: Checklist, policy

**Judge**:
A reviewer role that issues verdicts against a rubric and holds no decision
authority.
_Avoid_: Approver, gate

### Execution

**Coordinator**:
The single process that admits activities, owns run state, and advances the
compiled workflow. One is active at a time.
_Avoid_: Scheduler, orchestrator, server

**Worker**:
An isolated process that performs one activity attempt with no access to
control-plane credentials or policy writes.
_Avoid_: Agent, sandbox; not the assistant's [Worker](../assistant/CONTEXT.md#language), a
recurring agent identity

**Worker provisioner**:
The trusted adapter that places an admitted attempt on registered execution
capacity and reports its observed lifecycle. It grants no authority of its own.
_Avoid_: Scheduler, autoscaler, worker

**Compiled workflow**:
The immutable, digest-identified result of compiling a workflow definition,
execution profile, repository manifest, and organization snapshot for a run.
_Avoid_: Config snapshot, graph

**Compatibility manifest**:
The retained record that binds a run to its controller, compiler/schema,
execution-profile and adapter versions and each capability pool's worker-image
digest for restore and upgrade checks.
_Avoid_: Lockfile, latest versions, image tag

**Execution profile**:
The versioned repository file that defines stage prerequisites, artifact mappings,
the activity catalog, lifecycle policy, hooks, and delivery profiles.
_Avoid_: Settings, stage list

**Activity class**:
The kind of work an activity performs and the unit that supplies default model
choices for agent-executed activities.
_Avoid_: Role, agent type

**Activity executor**:
The kind of performer an activity requires: an agent using a model or a registered
tool implementation.
_Avoid_: Activity class, worker

**Executor adapter**:
The implementation behind one activity executor kind that reaches one integration target:
an API model provider, a coding harness, an ACP agent, a registered tool or a waiting person.
_Avoid_: Provider, driver, backend, connector

**Workflow binding**:
The versioned repository file that maps a work item type and step code to an activity class,
so a startable step names the activity to run. Not the step graph, which is WBS's.
_Avoid_: Workflow config, pipeline, step mapping

**Attempt**:
One admitted try of one activity on one exact claimed step, with its own state, agent run
and usage; continuation or reattachment retains that attempt and claim. A retry is a new
attempt of the same logical operation with a new exact claim
([retry protocol](../../openspec/changes/twilight-agentic-workflows/receiver-design.md#shared-semantic-records)).
_Avoid_: Job, execution, session, try

**Activity preparation**:
The identified request to create an executor session for one runtime attempt before its
activity turn is dispatched.
_Avoid_: Turn, admission, launch command

**Preparation intent**:
The retained activity preparation, selected manifest identity, executor version, exact WBS
target observation and local owner provenance for one admitted attempt.
_Avoid_: Open acknowledgement, execution permission

**Target observation**:
The exact work item and step identity projected from one retained WBS runtime-state
observation, including its scope, receiver ledger and basis.
_Avoid_: Workflow graph, eligibility approval

**Executor locator**:
The portable identity of a prepared executor session, its preparation, selected activity
and executor version.
_Avoid_: Live attachment, worker address

**Session attachment**:
The attributed opening or reattachment of an exact executor locator to one local owner
and epoch.
_Avoid_: Receiver grant, durable session capability

**Claim binding**:
The retained association of an attempt with its exact runtime claim request, acceptance
and receiver-generated claim identity.
_Avoid_: Thin claim authority, current grant

**Execution checkpoint**:
The last meaningful preparation, claim or turn position within one attempt, retained when
recovery or settlement changes that attempt's state.
_Avoid_: Second attempt, independent session state

**Execution history**:
An attempt's ordered execution submissions and original acknowledgements together with
its decision consumptions and settlement records.
_Avoid_: Current state, event subscription

**Creation key**:
The adapter-instance-scoped identity of one session preparation payload, reused for exact
retries of that preparation.
_Avoid_: Operation key, turn key, session ID

**Executor session**:
The adapter or backend conversation identity used as an attempt's agent run; it is distinct
from that attempt, its logical operation and its workflow run. The receiver's live runtime
claim identifies this session as its agent run.
_Avoid_: Attempt, workflow run, worker, provider response ID

**Turn key**:
The session-scoped identity of one immutable activity turn request, reused for exact
retries of that request.
_Avoid_: Creation key, decision ID, operation key

**Turn intent**:
The retained identity and immutable request for one activity turn whose dispatch and
outcome may need reconciliation.
_Avoid_: Turn result, execution fact, receipt

**Run store**:
Twilight Dash's durable record of runs, attempts and recovery facts, separate from the
lease authority and the observation store.
_Avoid_: Checkpoint, state file, database

**Execution fact**:
An observation of an attempt's claim, session, recovery, wait or quiescence, recorded
without performing the activity.
_Avoid_: Business outcome, launch instruction

**Execution command**:
A request to retain an execution fact, claim transition or turn intent for a named attempt,
with a stable identity reused for exact retries. A later observation is a distinct command.
_Avoid_: Fact digest, revision, WBS progress command

**Human wait**:
A persisted request for a person's choice, identified by its attempt and correlation key.
A later request within the same attempt has a fresh key even when its prompt repeats.
_Avoid_: Dependency completion, paused job

**Lifecycle point**:
A named stage, activity, tool, decision, rework, trigger or profile-change event
of a compiled workflow, the one key space for policies and hooks.
_Avoid_: Step, phase

**Trigger**:
An external cause of admission: a person's request, a schedule occurrence or a
verified webhook; it never proves that work started.
_Avoid_: Cron job, event

**Rework**:
Returning a deliverable to its owning activity because of a finding, counted in
rounds against the delivery profile's limit.
_Avoid_: Retry, fix

**Hook**:
A registered, versioned extension invoked at a lifecycle point with declared
capabilities and an explicit failure policy.
_Avoid_: Callback, script, plugin

**Admission**:
The decision to start an activity attempt once every required reservation and
policy check holds.
_Avoid_: Scheduling, launch

**Reservation**:
A claim on part of a capacity pool or budget held for one admitted activity.
_Avoid_: Allocation, quota

**Resource use**:
A specific resource managed for an execution and backed by runtime reservations; the use
remains attributable after the execution ends.
_Avoid_: Reservation, WBS occupancy, allocation

**Resource cleanup**:
Settlement of resource uses by preserving required work, withdrawing access, and verifying
release or accepted continuing ownership.
_Avoid_: Claim release, work outcome, garbage collection

**Resource release**:
Verified return of particular reserved runtime capacity after the corresponding use ends.
Returning reusable capacity and destroying a disposable resource are distinct releases.
_Avoid_: Lease expiry, cancellation, production release

**Release record**:
The attributable evidence for one verified resource release, including its capacity and
resource identity; retrying its delivery does not create a second release.
_Avoid_: Cleanup request, capacity report, receipt (without qualification)

**Retained resource**:
A resource use kept under an identified continuing owner, reason and review deadline,
whose physical capacity remains charged.
_Avoid_: Released reservation, free capacity

**Lease**:
Time-bounded ownership of a reservation or workspace, fenced by a token so an
expired owner cannot act.
_Avoid_: Lock, session

**Generation**:
One atomic grant of claims to a session in the admission authority, numbered from
one counter that never resets; its number fences every later write of that session.
See **Lease**.
_Avoid_: Attempt, version; not the WBS optimization [Generation](../../CONTEXT.md#deployment)

**Publication marker**:
The immutable ref recording that one integration's Git transaction committed, so a
later process can finish the publication without moving any ref again.
_Avoid_: Tag, flag

**Authority bootstrap**:
The explicit, one-time creation of a repository's admission authority store; opening
an absent store refuses instead.
_Avoid_: Initialization on open, auto-create

**Activation controller**:
Twilight Dash's second authority: the service that observes ready candidates and coordinates each
toolkit activation's independent review, checks, certification and publication for an exact
candidate and its admission context, owning the observation store. It shares no store, lock or
account with the admission authority.
_Avoid_: Observer, Tool Wiki controller, activation daemon, self-certifier, approval bot

**Observation tick**:
One bounded, timer-started pass of the activation controller over the provider's ready
candidates, recorded in the observation store as a numbered attempt with one terminal outcome.
_Avoid_: Poll, cron run, sync

**Invocation journal**:
The append-only record of one review harness invocation, from registration through its phases,
that Twilight Burokrat reads to judge review provenance.
_Avoid_: Harness log, transcript, audit trail

**Effect**:
An externally visible action a worker requests, recorded with a stable identity
before dispatch so its outcome can be reconciled.
_Avoid_: Side effect, call, tool use

**Fleet operation plan**:
A reviewed description of a proposed fleet membership change, binding its desired
and observed state, target identities, preconditions and expected effects.
_Avoid_: work plan, admission, permission to apply

**Recovery disposition**:
An audited, revision-checked operator decision that may release one named resource
from out-of-band evidence while leaving its uncertain effect outcome unchanged.
_Avoid_: Effect resolution, force release, completion

**Workspace lineage**:
The sequence of attempts that write to one repository checkout; one writer holds
it at a time.
_Avoid_: Branch, repository lineage

### Levers

**Delivery profile**:
A named, versioned bundle of activity choices, execution choices, resource limits,
and stopping conditions that a person selects for a run.
_Avoid_: Starting profile, mode, preset

**Profile epoch**:
An immutable interval of a run during which one resolved set of delivery-profile
settings applies to newly admitted work.
_Avoid_: Current profile, profile change

**Escalation ladder**:
The bounded sequence of models an activity class moves through when an attempt
ends in refusal, gate failure or a blocking finding.
_Avoid_: Fallback, retry policy

**Provider-unavailable outcome**:
An attempt outcome stating that its selected provider could not serve it; it may
trigger only bounded same-model retry and consumes no rework round or escalation
step.
_Avoid_: Failure, refusal, fallback

**Rate card**:
The organization's versioned prices for measured provider usage, with effective
dates and explicit charge categories.
_Avoid_: Pricing, vendor list

**Organization snapshot**:
The immutable, digest-identified organization floors, capacity pools, and rate
card supplied when a workflow is compiled for a run.
_Avoid_: Server defaults, current organization settings

**Budget account**:
The one run-owned account that holds its authorized targets, hard caps,
reservations, and consumption across attempts, retries, and child work.
_Avoid_: Attempt budget, spending estimate

**Delivery charge**:
An attributable cost of a model, tool, service or person's work on a run, kept
with its reserved maximum, pricing basis and observed consumption.
_Avoid_: Token count, budget allowance

**Agent time**:
The sum of time during which agent sessions occupy execution capacity, including
provider or tool waits while those sessions remain occupied.
_Avoid_: Run elapsed, queue wait

**Run elapsed**:
Wall-clock time from a run's creation to its terminal time or the observation time,
including queueing, decisions, pauses, and recovery.
_Avoid_: Agent time, workdays

**Run ledger**:
The run's attributable record of planned, reserved, and measured consumption,
waits, human effort, serving choices, and profile epochs.
_Avoid_: Usage, bill

**Accepted outcome**:
A unit of delivered work a client would pay for, counted by Dash per [first-parent merge into
`main`](../../openspec/changes/dash-account-outcomes/specs/efficiency-breakdown/spec.md#requirement-accepted-outcomes-are-read-from-the-default-branchs-merge-history),
including hand merges, with a [WBS step stated
done](../../openspec/changes/dash-account-outcomes/design.md) proposed as a future unit. For a
[delivery
run](../../openspec/changes/twilight-control-plane/specs/twilight/control-plane/spec.md#requirement-versioned-inspectable-workflow-configuration),
each required activity must pass or have its modeled inapplicable disposition, and the run must
reach handoff for factory-core or an observed production release for personal-delivery.
_Avoid_: Done, merged PR, ticket, deliverable count

**Usage attribution**:
The stated rule by which measured harness usage is assigned to one accepted outcome or to
an explicit unattributed remainder with its reason.
_Avoid_: Cost allocation, chargeback, guess

**Efficiency breakdown**:
A reconciled explanation of an outcome's cost through its requests, attempts,
model turns, token categories, tool context, and rates. It observes cost drivers
and grants no spending authority.
_Avoid_: Cost equation, budget, optimization score

**Activity benchmark**:
A versioned evaluation of model and execution choices for one activity class on
authored adversarial cases and retained real work under fixed quality.
_Avoid_: Model leaderboard, whole-run profile comparison

**Optimization proposal**:
An evidence-linked request to change a factory default for a named cost or elapsed-time
driver, with its expected payback, quality floor and stopping condition.
_Avoid_: Automatic tuning, saving

**Outcome record**:
The versioned record of a terminal run and candidate under a named evaluation,
including acceptance, rework, findings, observations, costs, and later defect reports.
_Avoid_: Score, report

**Evaluation**:
The shared acceptance definition, rubrics, observations, cohort, and defect window
under which outcome records can be compared.
_Avoid_: Delivery profile, score formula

**Escaped defect**:
A defect reported against an accepted outcome within the configured window after
acceptance.
_Avoid_: Bug, regression

### Authority

**Organization**:
The owning party for repositories, members, and policy floors; one is configured
at bootstrap.
_Avoid_: Tenant, account; not the WBS [Organization](../../CONTEXT.md#organization-access), the
access boundary for WBS projects

**Installation operator**:
The party responsible for maintaining and restoring a Twilight installation on
behalf of its owner. The operator and owner may be the same party.
_Avoid_: Organization, user

**Safety floor**:
A mandatory policy at platform, organization, or repository level that lower-level
settings may not loosen.
_Avoid_: Default, baseline

**Decision token**:
A short-lived credential issued by an authenticated interactive human flow that
binds one human decision to one subject and consumer and authorizes at most one
decision command.
_Avoid_: Approval token, bearer token

**Discovery envelope**:
The displayed, versioned authority a request grants to discovery work before a
plan exists: write paths, limits, deadline, and read-only code access.
_Avoid_: Budget, pre-approval

**Critic**:
A reviewer with read scope that produces findings and holds no decision authority;
a safety critic is a critic with a safety rubric.
_Avoid_: Judge, safety agent, approver

### Planning and delivery

**Repository manifest**:
The versioned file that identifies a client repository, its template and adapter
versions, context roots, planning settings, default delivery profile and policy
references.
_Avoid_: Config, settings file, planning manifest

**Plan lock**:
The file in a source candidate that pins its change-keyed plan references, export
digests and input receipt snapshot.
_Avoid_: Lockfile, manifest

**Progress receipt**:
A revision of a task's measured usage or checkbox state, distinct from the
approved task definition.
_Avoid_: Completion receipt, status

**Bound progress receipt**:
A progress receipt tied to one complete exported plan reference.
_Avoid_: Fresh receipt, authenticated receipt

**Selected accepted reference**:
The plan reference a caller independently chooses as the acceptance basis for local progress admission.
_Avoid_: Current WBS state, live authority

**Planning broker**:
The one principal per repository that validates and publishes accepted planning
revisions.
_Avoid_: Backlog service, writer

**Plan reference**:
The tuple of repository, plan, change, planning commit, source base commit, and
requirements digest that names one accepted plan for one source basis. Its type is `PlanRef`.
_Avoid_: Plan id, plan version

**Source candidate**:
A source commit that pins the plan references, prior evidence and task exports
for its changes and is the subject of verification and approval.
_Avoid_: Branch, build, release

**Input receipt snapshot**:
The immutable selection of accepted prior completion receipts used to admit and
verify a source candidate, including the selected integration status.
_Avoid_: Latest progress, candidate output

**Completion receipt**:
An attributed record that a planning task was completed on a named source
candidate, with its tests, verdicts, and integration status; it is an output of
that candidate's work, available as input to later candidates.
_Avoid_: Checkbox, done flag

**Candidate revision**:
The accepted planning revision a command was validated against and expects to be
current when the broker advances the accepted ref.
_Avoid_: Head, latest plan, base

**Materialized candidate view**:
The working checkout that native Backlog tools read and write; its edits are
proposals that must be imported through the broker to become accepted planning
state.
_Avoid_: Working copy, the plan, checkout

**Candidate**:
The exact revision or artifact an approval, verification, or release names.
_Avoid_: Version, latest

**Evaluation coverage**:
The recorded applicability and actual judgment of each registered rule for each
selected candidate subject.
_Avoid_: Infrastructure health, certification, inventory completeness

**Coverage subject**:
One committed candidate path together with its Git mode and object identity,
explicitly selected for evaluation coverage.
_Avoid_: File family, extension group, inferred scope

**Coverage exclusion**:
A reviewed explanation that a registered rule does not apply to one coverage
subject; it supplies no judgment of that subject.
_Avoid_: Passed check, evaluation, waiver

**Task export**:
The leaf tasks of an accepted plan with their ancestry, estimates and dependencies, bound by the plan reference.
_Avoid_: Task list, plan copy

**Native estimate unit**:
The minutes or workdays in which a plan step's three-point estimates are authored.
_Avoid_: Duration unit, converted days

### Delivery observation

**Change request**:
A proposed integration of an identified source revision into a target repository revision or branch.
_Avoid_: Pull request as the universal term

**Delivery observation**:
A source-attributed reading of a change request and its delivery checks at a particular time, including the limits of what was observed.
_Avoid_: Acceptance, progress receipt

**Delivery run**:
A provider-observed invocation of a delivery pipeline for an identified revision.
_Avoid_: Workflow run (the factory work-request lifecycle)

**Delivery attempt**:
One initial or repeated invocation within a delivery run.
_Avoid_: A new change request

**Delivery execution**:
One execution of a check or job within a delivery attempt, with its observed timing and execution resource attribution. It is a provider observation, not an `agent_minutes` measure, which the budgets change derives from attempt spans.
_Avoid_: Runner as the identity of work

**Carried execution**:
A previously performed execution whose outcome is reused by a later delivery attempt without repeating its work.
_Avoid_: Retry execution

**Delivery timing receipt**:
A source-attributed record of one delivery interval, its measurement basis, outcome and evidence completeness, linked to the work it describes.
_Avoid_: Deployment success, acceptance receipt

**Delivery timing cohort**:
Delivery observations selected by an explicit workload and execution-context rule for a timing comparison, including failed and unfinished attempts.
_Avoid_: Successful runs only, interchangeable workloads

**Delivery timing comparison**:
A reproducible comparison between baseline and candidate cohorts that states the observed difference, evidence limits and whether an improvement claim is supported.
_Avoid_: Speedup inferred from one run

**Delivery finding**:
A retained, evidence-linked assessment of a delivery bottleneck, regression or observation gap, with a stable identity and a lifecycle across repeated observations.
_Avoid_: Proven cause, automatic repair authority

**Delivery observation health**:
The freshness, coverage and collection status of delivery evidence, independent of whether the observed application or verification passed.
_Avoid_: Application health, successful deployment

**Release profile**:
The named verification and build policy selected for a release. Fast development acceptance and full acceptance are distinct claims.
_Avoid_: Force, unsafe mode, skip checks

**Composite release**:
The selection of immutable service artifacts that together form one environment release, with the requested source identities recorded separately from reused artifact origins.
_Avoid_: One source revision for every artifact

**Service artifact**:
An immutable deployable service image with its own source and build identity, reusable by a later compatible composite release.
_Avoid_: Latest image

## Registry foundation

**Registry release bundle**:
The exact image roots belonging to one product publication and its trusted completion or promotion receipt.
_Avoid_: release tag, image collection

**Registry publication reservation**:
The byte and inode obligation owned by an unresolved registry publication.
_Avoid_: upload lease, expiring allowance

**Registry image protection**:
An attributable owner's continuing obligation to retain exact image roots and their dependencies.
_Avoid_: tag pin, cache promise

**Registry maintenance record**:
The durable owner, recovery token and ordered phase of one registry maintenance operation.
_Avoid_: maintenance proof, physical authorization
