import type { AuthenticatedUser } from '@wbs/contracts';
import type { Permission } from '@wbs/domain';
import {
  bodyBytesRefusal,
  buildScheduleBody,
  CalendarRangeError,
  canonicalisePlanInputV13,
  type CanonicalPlanInputV13,
  DEFAULT_SAVED_PLAN_QUOTA,
  defaultSavedPlanName,
  planInputRowsOf,
  PlanInputVersionError,
  type PlanScheduleValue,
  type PlanSide,
  projectSavedPlanInput,
  projectSavedStepIdentity,
  readSavedConnectedScheduleBody,
  readSavedPlainScheduleBody,
  SavedHistoryError,
  type SavedPlanQuota,
  type SavedPlanQuotaRefusal,
  type Schedule,
  SCHEDULE_ALGORITHM_ID,
  ScheduleCycleError,
  serialiseCanonicalPlanInput,
  serialiseScheduleBody,
  serializeSavedConnectedScheduleBody,
  type StepIdentityRead,
} from '@wbs/domain';

import type { RefusedOrganizationAccess, ResourceAccess } from '../../ports/organization-access';
import type { Digest } from '../../ports/runtime';
import type { ResolvedPlanInputReads } from '../../ports/saved-plan-capture-values';
import type {
  SavedPlanBodyWrite,
  SavedPlanScheduleWrite,
  SavedPlanTouchWrite,
  SavedPlanWrite,
  ScopedSavedPlanWrite,
  StoredSavedPlan,
} from '../../ports/saved-plan-values';
import type { Scheduler, ScheduleRead } from '../../ports/scheduler';
import type {
  AccessRefused,
  LivePlanRead,
  SharedPeopleRead,
} from '../../ports/shared-people-values';
import type {
  SavedCurrentCapture,
  WorkPackageObservation,
} from '../../ports/work-package-observation';
import { captureConnectedHistory, type ConnectedHistoryCapture } from './connected-history';
import { compareSavedPlanMeaning } from './plan-comparison-meaning';
import type { SavedPlanResource } from './saved-plan.resource';
import { summarizeSavedComparisonSide } from './saved-plan-comparison';
import { bodyByteLength } from './saved-plan-integrity';
import { scheduleInputOfCaptured } from './saved-plan-schedule';
import type {
  SavedPlanCompareOutcome,
  SavedPlanListEntry,
  SavedPlanRead,
  SavedPlanReadBody,
  SavedPlanReadOutcome,
  SavedPlanSideOutcome,
  SavedPlanSideRef,
  SavedPlanTouchResult,
  VerifiedSavedPlanOutcome,
} from './saved-plan-values';
import { SavedPlanWriteError } from './saved-plan-write-error';

const representableScheduleBody = (
  planned: Schedule,
  startDate: Parameters<typeof buildScheduleBody>[1],
  algorithmId: string,
): ReturnType<typeof buildScheduleBody> | null => {
  try {
    return buildScheduleBody(planned, startDate, algorithmId);
  } catch (failure) {
    if (failure instanceof CalendarRangeError) return null;
    throw failure;
  }
};

/**
 * Why a saved plan has no schedule body.
 *
 * The three the spec names, and no fourth: `pending` while an optimization run
 * has not answered, `infeasible` for a plan whose dependencies form a cycle,
 * `unavailable` for a scheduling attempt that could not be made at all. Absence
 * always has a reason — `saved_plan`'s check constraint refuses a schedule-less
 * row without one, and a comparison renders it rather than borrowing the live
 * scheduler's dates for a side that never had any.
 */
export type SavedPlanScheduleAbsentReason = 'pending' | 'infeasible' | 'unavailable';

/** What one save asks for. The bodies are read, never passed in. */
export interface SavedPlanSaveRequest {
  readonly workPackageId: string;
  /**
   * Optional, per assumption A-1: "save writes immediately with the server
   * timestamp as the default name, and naming is an edit afterwards, not a
   * modal". Absent means {@link defaultSavedPlanName} over this save's
   * `created_at` — chosen **here** and never by a caller, because no clock but
   * the one that stamps the record may name it.
   *
   * `undefined` rather than `null`, and that is the narrower of the two on
   * purpose: `null` in this codebase means "no such thing" as a stored fact
   * (see {@link SavedPlanSaveRequest.createdById}), whereas an absent name is a
   * caller declining to choose one and getting a real name anyway. No saved
   * plan is ever nameless.
   */
  readonly name?: string;
  /** The saver's display name, stored by value — never a `users` reference. */
  readonly createdBy: string;
  /**
   * The saving account, by reference — what task 6.1's permission rule reads.
   *
   * Required and nullable, never optional: `null` says "no account is behind
   * this save", so no legacy author right remains. Scoped managers use current
   * permissions. A caller must state this provenance explicitly; see
   * {@link SavedPlanWrite.createdById}.
   */
  readonly createdById: string | null;
  /** Reclassified by the writer on its separate connection, after capture. */
  readonly scoped?: ScopedSavedPlanWrite;
  /** Human authority already admitted by the route; rechecked with a shared snapshot. */
  readonly access?: ResourceAccess;
}

/**
 * The save answers, including a scoped in-transaction permission refusal.
 *
 * `refused` carries the quota refusal rather than a boolean because the caller
 * has to say *which* limit was hit; `no_work_package` is separate from `refused`
 * because a work package that does not exist is not a work package over its quota, and a
 * route maps them to different statuses.
 *
 * `snapshot_busy` is separate from `refused` for the same reason and a stronger
 * one: a quota refusal is a fact about the work package that will still be true in a
 * second, and this one is a fact about *this instant* that a retry may find
 * gone. A surface that folded them together would offer "try again" for a
 * work package at its hundredth plan, or fail to offer it here (task 8.5).
 */
export type SavedPlanSaveOutcome =
  | { readonly outcome: 'saved'; readonly record: SavedPlanWrite }
  | { readonly outcome: 'forbidden'; readonly permission?: Permission }
  | { readonly outcome: 'refused'; readonly refusal: SavedPlanQuotaRefusal }
  | { readonly outcome: 'no_work_package' }
  /** Another connection held the write lock. Nothing was written; a retry may succeed. */
  | { readonly outcome: 'snapshot_busy' };

/** A mounted request retains the authenticated actor until the Source rechecks current authority. */
export interface SavedPlanObservedSaveRequest {
  readonly workPackageId: string;
  readonly actor: AuthenticatedUser;
  readonly access: ResourceAccess;
  readonly name?: string;
}

/** Source admission preserves complete policy bodies independently of the later writer outcome. */
export type SavedPlanObservedSaveOutcome =
  | SavedPlanSaveOutcome
  | { readonly outcome: 'not_found' }
  | { readonly outcome: 'access_refused'; readonly refusal: RefusedOrganizationAccess };

export { mayTouchSavedPlan } from './saved-plan.resource';
export type {
  SavedPlanCompareOutcome,
  SavedPlanListEntry,
  SavedPlanRead,
  SavedPlanReadBody,
  SavedPlanReadOutcome,
  SavedPlanReadSchedule,
  SavedPlanSideRef,
  SavedPlanTouchResult,
} from './saved-plan-values';

export interface SavedPlanServiceOptions {
  /**
   * How a body's hash is taken and re-taken.
   *
   * Required, with no default: the hash a reader recomputes has to be the one
   * the writer took, and a service that reached for `node:crypto` would be
   * saying which runtime it is (D10).
   */
  readonly digest: Digest;
  readonly resource: SavedPlanResource;
  /** The saved plan's id. Injected so a test can name the row it then reads. */
  readonly newId: () => string;
  /** Epoch seconds. Injected for the same reason `createdAt` exists at all. */
  readonly now: () => number;
  /**
   * The three limits, **read once here** and not at the call site (task 4.7).
   * A literal at the call site is a limit each caller may spell differently.
   */
  readonly quota?: SavedPlanQuota;
  /** The installed scheduling capability used after captured reads detach. */
  readonly scheduler: Scheduler;
  /** Shared/connected capture keeps component selection coherent; isolated reads use the legacy capture store. */
  readonly captureSharedPlan?: (
    workPackageId: string,
    access: ResourceAccess,
    snapshotOpened?: () => void,
  ) => Promise<
    | SharedPeopleRead
    | AccessRefused
    | Extract<LivePlanRead, { kind: 'connected' }>
    | { readonly kind: 'isolated' }
  >;
}

/** A human whose admission expired before the shared read snapshot opened. */
export class SavedPlanCaptureRefusal extends Error {
  constructor(readonly refusal: AccessRefused['refusal']) {
    super(`Saved-plan capture refused: ${refusal}`);
    this.name = 'SavedPlanCaptureRefusal';
  }
}

/**
 * The scheduling attempt, as a union rather than a nullable `Schedule`.
 *
 * A cycle is not "no dates"; it is a reason there are none, and the two have to
 * be distinguishable at the type level or the writer will store the first as
 * the second.
 */
type CapturedSchedule =
  | { readonly present: true; readonly planned: Schedule; readonly algorithmId: string }
  | { readonly present: false; readonly absentReason: SavedPlanScheduleAbsentReason };

/** One capture's reads and the outcome of scheduling them. */
interface ScheduleAttempt {
  readonly reads: ResolvedPlanInputReads;
  readonly schedule: CapturedSchedule;
}

interface SerializedSchedulePlan {
  readonly input: CanonicalPlanInputV13;
  readonly inputBytes: string;
  readonly schedule:
    | { readonly present: false; readonly absentReason: SavedPlanScheduleAbsentReason }
    | {
        readonly present: true;
        readonly bytes: string;
        readonly version: number;
        readonly algorithmId: string;
      };
}

/**
 * A body and the hash taken over the exact bytes that will be stored.
 *
 * Serialize, hash, store — in that order and over one string, so the hash a
 * reader recomputes is over the bytes it read and not over a second rendering
 * of the same value. Every `JSON.stringify` in this feature is upstream of this
 * function; nothing re-serializes after the digest is taken.
 */
async function bodyWrite(
  digest: Digest,
  bytes: string,
  schemaVersion: number,
): Promise<SavedPlanBodyWrite> {
  return { schemaVersion, bytes, sha256: await digest.sha256(bytes) };
}

/**
 * Saves a plan: capture, schedule, serialize, hash, check, write.
 *
 * **Order is the design (design.md, "Write order").** Per-body byte checks
 * first, because they depend on nothing in the database. Then `BEGIN
 * IMMEDIATE`, and only inside it the count and total — read outside, two saves
 * at 99 of 100 both pass and both commit while "refused before any row is
 * written" stays technically true. {@link SavedPlanResource.writePlan} takes that
 * second check as a parameter for exactly this reason, so this class hands it
 * over rather than running it first.
 */
export class SavedPlanService {
  private readonly quota: SavedPlanQuota;

  constructor(private readonly opts: SavedPlanServiceOptions) {
    this.quota = opts.quota ?? DEFAULT_SAVED_PLAN_QUOTA;
  }

  /**
   * Hands back one saved plan's stored bytes, or says why it will not.
   *
   * **Nothing is recomputed and nothing is parsed** (task 5.1). The bodies go
   * out as the bytes on disk, and this method holds no scheduler, no clock and
   * no plan input: the whole value of a saved plan is that it answers with what
   * was true when it was saved, and a reader that re-derived anything would
   * answer with what is true now while looking identical on every field a test
   * usually asserts.
   *
   * **What it does do is check** (task 5.1b). Every read recomputes SHA-256
   * over each body's stored bytes and compares it with the header, because a
   * hash nothing recomputes is a comment. 2.4's guard is a source scan — it
   * proves no `UPDATE` is written in this repository, and cannot see a disk
   * fault, a restored backup or a write from outside this process. A mismatch
   * is a typed refusal naming the plan and the body; it is never repaired and
   * never defaulted, because the bytes are the record and this code has no
   * standing to guess what they should have been.
   */
  async read(savedPlanId: string): Promise<SavedPlanReadOutcome> {
    return this.opts.resource.readPlan(savedPlanId);
  }

  /** Verifies detached stored bytes with the existing integrity/version rules, after admission has settled. */
  readStoredPlan(stored: StoredSavedPlan) {
    return this.opts.resource.readStoredPlan(stored);
  }

  /** Projects an already admitted saved side without persistence or current-plan capture. */
  async readStoredSide(stored: StoredSavedPlan): Promise<SavedPlanSideOutcome> {
    return this.projectVerifiedRead(
      await this.opts.resource.verifyStoredPlan(stored),
      stored.header.id,
    );
  }

  /**
   * Compare the existing current capture using save's exact input and schedule serializers.
   * Connected evidence retains captured component placement and optimization boundaries; ordinary
   * isolated and shared observations use current input13/schedule3 with actual captured parent and own leaf orders.
   * No quota or write is consumed. Missing work packages return null; expired capture authority throws.
   */
  async workPackageCurrentPlan(
    workPackageId: string,
    access?: ResourceAccess,
  ): Promise<PlanSide | null> {
    const captured = await this.captureSchedulePlan(workPackageId, access);
    if (captured === null) return null;
    return projectCurrentSide(captured);
  }

  /** Projects a completed current-purpose value without acquiring, capturing or consulting a live cache. */
  projectCapturedCurrent(captured: SavedCurrentCapture, workPackageId: string): PlanSide {
    return projectCurrentSide(this.serializeCompletedCapture(captured, workPackageId));
  }

  /** Converts only completed evidence; no current capture or scheduling capability is consulted. */
  private serializeCompletedCapture(
    captured: SavedCurrentCapture,
    workPackageId: string,
  ): SerializedSchedulePlan {
    let attempt:
      ScheduleAttempt | { readonly kind: 'connected'; readonly history: ConnectedHistoryCapture };
    if (captured.kind === 'connected')
      attempt = { kind: 'connected', history: captureConnectedHistory(captured, workPackageId) };
    else if (captured.kind === 'local')
      attempt =
        captured.scheduled.kind === 'cycle'
          ? { reads: captured.reads, schedule: { present: false, absentReason: 'infeasible' } }
          : this.attemptOfScheduled(captured.reads, captured.scheduled);
    else if (captured.kind === 'engine_unavailable')
      attempt = {
        reads: captured.reads,
        schedule: { present: false, absentReason: 'unavailable' },
      };
    else if (captured.kind === 'unavailable')
      attempt = { reads: captured.reads, schedule: { present: false, absentReason: 'infeasible' } };
    else attempt = this.attemptOfScheduled(captured.reads, captured.scheduled);
    return this.serializeCapturedAttempt(attempt);
  }

  /**
   * A work package's saved plans, newest first — headers only, and **unverified**.
   *
   * The asymmetry with {@link read} is the point and not an oversight. `read`
   * recomputes both digests because it is handing over bytes somebody will act
   * on; this hands over an index, and verifying it would mean reading every
   * stored body of every plan to draw a list of names. A plan whose bytes are
   * damaged is listed like any other and refuses when it is opened, which is
   * also the only behaviour under which a corrupt plan can be found and deleted
   * rather than becoming a row that occupies quota and cannot be reached.
   *
   * The absent reason is passed through as stored, not narrowed to the three
   * this build knows. That is {@link SavedPlanResource.readPlan}'s rule and this stays consistent
   * with it: refusing a list because one row's reason string is unfamiliar
   * would deny access to every other plan in the work package over a label.
   */
  async list(workPackageId: string): Promise<SavedPlanListEntry[]> {
    return this.opts.resource.listPlans(workPackageId);
  }

  /**
   * Compares two sides of one work package's plan (task 7.3b's service half).
   *
   * **Both sides are resolved against `workPackageId`, and a saved plan that
   * belongs elsewhere answers `not_found`.** The work package id is not decoration
   * on this route the way it would be on {@link read}: `current` has no id of
   * its own and can only mean "the live plan of the work package named in the path",
   * so the path's work package is load-bearing here. Once it is, a side that names a
   * plan of some *other* work package has to be refused rather than compared, or the
   * route quietly compares two work packages and reports every work item of each as
   * added and removed — and, worse, a caller who may read work package A's plans
   * could name one of them beside `current` on work package B.
   *
   * `not_found` rather than a distinct "wrong work package": the caller learns
   * exactly what a caller naming a plan id that does not exist learns, which is
   * the same rule {@link read}'s single-prefix URL enforces structurally.
   *
   * Stored bytes, hashes and links are verified by {@link SavedPlanResource.readPlan}.
   * The versioned projection then separates common authored facts from original parent,
   * retired-owner and dependency evidence. Historical formats retain their own grammar;
   * comparison never rewrites a body or invents facts absent from its original version.
   */
  async compare(
    workPackageId: string,
    left: SavedPlanSideRef,
    right: SavedPlanSideRef,
    access?: ResourceAccess,
  ): Promise<SavedPlanCompareOutcome> {
    const leftSide = await this.sideOf(workPackageId, left, access);
    if (leftSide.outcome !== 'side') return leftSide;
    // Proof: removing reuse made mounted `captures current/current once` observe two captures.
    const rightSide =
      left.kind === 'current' && right.kind === 'current'
        ? leftSide
        : await this.sideOf(workPackageId, right, access);
    if (rightSide.outcome !== 'side') return rightSide;
    return this.compareSides(left, leftSide.side, right, rightSide.side);
  }

  /** Compares already resolved sides using only their historical meaning and original references. */
  compareSides(
    left: SavedPlanSideRef,
    leftSide: PlanSide,
    right: SavedPlanSideRef,
    rightSide: PlanSide,
  ): Extract<SavedPlanCompareOutcome, { readonly outcome: 'compared' }> {
    return {
      outcome: 'compared',
      diff: compareSavedPlanMeaning(leftSide, rightSide),
      // Proof: forcing a current read made the poisoned-capability SQLite comparison throw.
      left: summarizeSavedComparisonSide(leftSide, left),
      right: summarizeSavedComparisonSide(rightSide, right),
    };
  }

  /**
   * One side of {@link compare}, or the refusal that stands in for it.
   *
   * `current` answering `null` is `no_work_package`: {@link workPackageCurrentPlan}
   * returns it when the work package is gone, which is the same fact the route's own
   * work package read would have found a moment earlier.
   */
  private async sideOf(
    workPackageId: string,
    ref: SavedPlanSideRef,
    access?: ResourceAccess,
  ): Promise<SavedPlanSideOutcome> {
    if (ref.kind === 'current') {
      const side = await this.workPackageCurrentPlan(workPackageId, access);
      return side === null ? { outcome: 'no_work_package' } : { outcome: 'side', side };
    }
    /*
      **Scope before bytes**, and the order is the finding.

      This check used to sit *after* `read`, which verifies every stored byte
      and can answer `corrupt`. A corrupt saved plan belonging to **another**
      work package therefore left here as 422 `corrupt` — naming the foreign id and
      its condition — where every foreign plan is promised the same
      indistinguishable 404 an unknown id gets. Sol's I2 on PR 202: the path's
      work package id was authoritative on the healthy path and not on the error
      paths, which is where a prober would look.

      `principalsOf` is the right read for it and already exists for exactly
      this shape of question: one header row, no bodies parsed, no hashes
      recomputed. It is what the resource's touch methods authorize rename and
      delete off, and for the reason stated there — a plan too damaged to open
      must still be answerable *about*.

      No second scope check after the read: `work_package_id` is written once and
      never updated (`saved-plan.ts`: "No `UPDATE` is issued here, ever", and
      rename touches `name` alone), so the two reads cannot disagree about
      which work package owns a plan.
    */
    const found = await this.opts.resource.verifyPlanForWorkPackage(workPackageId, ref.savedPlanId);
    if (found.outcome === 'not_found')
      return { outcome: 'not_found', savedPlanId: ref.savedPlanId };
    return this.projectVerifiedRead(found, ref.savedPlanId);
  }

  private projectVerifiedRead(
    found: Exclude<VerifiedSavedPlanOutcome, { readonly outcome: 'not_found' }>,
    savedPlanId: string,
  ): SavedPlanSideOutcome {
    if (found.outcome === 'corrupt') {
      return { outcome: 'corrupt', savedPlanId, refusal: found.refusal };
    }
    /*
      `planSideOfRead` normalises the stored input forward, and that throws.

      `normalisePlanInputForward` refuses a version it cannot bring to this
      build's — unparseable, from the future, or with no upgrade step — by
      throwing `PlanInputVersionError`, and nothing caught it here. Elysia
      answered **500** for a database state the code anticipates by name, which
      R5 forbids: a plan this node cannot read is a modelled refusal, not a
      crash. Gemini's F-02 on PR 202. It joins the other three integrity
      refusals and leaves as the same 422 the route already sends for `corrupt`.
    */
    try {
      return {
        outcome: 'side',
        side: planSideOfRead(found.verified.plan, found.verified.stepIdentity),
      };
    } catch (failure) {
      if (failure instanceof SavedHistoryError)
        return {
          outcome: 'corrupt',
          savedPlanId,
          refusal: {
            reason: 'body_invalid',
            savedPlanId,
            body: failure.path.startsWith('$.schedule') ? 'schedule' : 'input',
            path: failure.path,
            code: failure.code,
          },
        };
      if (!(failure instanceof PlanInputVersionError)) throw failure;
      return {
        outcome: 'corrupt',
        savedPlanId,
        refusal: {
          reason: 'input_version_unreadable',
          savedPlanId,
          body: 'input',
          storedVersion: failure.storedVersion,
          readerVersion: failure.readerVersion,
          versionReason: failure.reason,
        },
      };
    }
  }

  /**
   * The work package a saved plan belongs to, from its header alone, so a corrupt
   * plan still answers; null for a plan that is not there. Routes addressed by
   * a saved plan's id check that work package against the caller's access.
   */
  workPackageOf(savedPlanId: string): Promise<string | null> {
    return this.opts.resource.workPackageOfPlan(savedPlanId);
  }

  /**
   * Renames a saved plan, if `actorId` may touch it. Writes `name` and nothing
   * else — the repository's one `UPDATE` is the whole of the write.
   *
   * **Header-only authorization rechecked by the actual writer, never off {@link read}.** `read` verifies
   * every stored byte and can answer `corrupt`, and a corrupt plan must stay
   * renameable and deletable or it holds its work package's quota forever with
   * nothing able to reach it. Routing the check through `read` would make "your
   * saved plan is damaged" and "you may not rename your damaged saved plan" the
   * same answer.
   *
   * **Not the work package's ordinary write rule** (`canEdit`), and that is the point
   * of task 6.1: on an unrestricted work package every authenticated account may
   * write, so the ordinary rule would let any account relabel anybody's
   * permanent record. A saved plan is not an editable row of the plan; it is
   * somebody's record of it.
   */
  async rename(
    savedPlanId: string,
    actorId: string,
    name: string,
    touch: SavedPlanTouchWrite,
  ): Promise<SavedPlanTouchResult> {
    return this.opts.resource.renamePlan(savedPlanId, actorId, name, touch);
  }

  /**
   * Deletes a saved plan, if `actorId` may touch it. Both body rows go with the
   * header, by the schema's own cascade.
   *
   * The same rule as {@link rename} and deliberately the same one: deleting is
   * the only way a saved plan leaves, so anybody who may relabel a record may
   * also destroy it and nobody else may do either.
   */
  async delete(
    savedPlanId: string,
    actorId: string,
    touch: SavedPlanTouchWrite,
  ): Promise<SavedPlanTouchResult> {
    return this.opts.resource.deletePlan(savedPlanId, actorId, touch);
  }

  async save(request: SavedPlanSaveRequest): Promise<SavedPlanSaveOutcome> {
    const timing: { openedAt?: number } = {};
    const captured = await this.captureSchedulePlan(request.workPackageId, request.access, timing);
    if (captured === null) return { outcome: 'no_work_package' };
    const createdAt = timing.openedAt;
    // Proof: removing this refusal resolved the save when the capture omitted its timestamp.
    if (createdAt === undefined) throw new Error('saved-plan capture did not report its snapshot');
    return this.persistCapturedPlan(request, captured, createdAt);
  }

  /**
   * Stamps before acquisition and saves the Source purpose's completed, detached evidence.
   * Source failures remain outside the saved-body version classifier; only the subsequent
   * conversion/serialization/hash/quota/write boundary is wrapped. The writer independently
   * rechecks scoped authority after the read loan closes.
   */
  async saveObserved(
    request: SavedPlanObservedSaveRequest,
    observation: Pick<WorkPackageObservation, 'captureSavedPlan'>,
  ): Promise<SavedPlanObservedSaveOutcome> {
    request = structuredClone(request);
    let createdAt: number;
    try {
      createdAt = this.opts.now();
    } catch (cause) {
      // Proof: omitting this wrapper failed `observed save preserves clock failure
      // classification before any observation` at its SavedPlanWriteError constructor
      // assertion; exact restoration passed (one-loan-clock-classification-v132).
      throw new SavedPlanWriteError(cause);
    }
    const observed = await observation.captureSavedPlan(
      { kind: 'human', principal: request.actor, expectedAccess: request.access },
      request.workPackageId,
    );
    if (!observed.ok) return { outcome: 'access_refused', refusal: observed };
    if (observed.value.kind === 'not_found') return { outcome: 'not_found' };
    if (observed.value.kind === 'forbidden')
      return {
        outcome: 'forbidden',
        ...(observed.value.permission === undefined
          ? {}
          : { permission: observed.value.permission }),
      };
    const { access, captured } = observed.value;
    const admitted: SavedPlanSaveRequest = {
      workPackageId: request.workPackageId,
      ...(request.name === undefined ? {} : { name: request.name }),
      createdBy: request.actor.username,
      createdById: request.actor.id,
      access,
      ...(access.kind === 'scoped'
        ? {
            scoped: {
              organizationId: access.scope.organizationId,
              actorId: request.actor.id,
              principal: access.principal,
              operation: 'save' as const,
            },
          }
        : {}),
    };
    try {
      return await this.persistCapturedPlan(
        admitted,
        this.serializeCompletedCapture(captured, request.workPackageId),
        createdAt,
      );
    } catch (cause) {
      throw new SavedPlanWriteError(cause);
    }
  }

  /** Both explicit save paths persist identical serialized bytes under the existing writer policy. */
  private async persistCapturedPlan(
    request: SavedPlanSaveRequest,
    captured: SerializedSchedulePlan,
    createdAt: number,
  ): Promise<SavedPlanSaveOutcome> {
    const input = await bodyWrite(
      this.opts.digest,
      captured.inputBytes,
      captured.input.schemaVersion,
    );
    const schedule: SavedPlanScheduleWrite = captured.schedule.present
      ? {
          present: true,
          body: await bodyWrite(
            this.opts.digest,
            captured.schedule.bytes,
            captured.schedule.version,
          ),
          inputSha256: input.sha256,
          algorithmId: captured.schedule.algorithmId,
        }
      : captured.schedule;

    const early = bodyBytesRefusal(
      {
        input: bodyByteLength(input.bytes),
        schedule: schedule.present ? bodyByteLength(schedule.body.bytes) : null,
      },
      this.quota,
    );
    if (early !== null) return { outcome: 'refused', refusal: early };

    const record: SavedPlanWrite = {
      id: this.opts.newId(),
      workPackageId: request.workPackageId,
      // A-1's default, off the `createdAt` above rather than a second clock
      // read: the name and the timestamp it claims to be are one value. `??`
      // and not `||`, so a caller who genuinely sends `''` is refused by the
      // route's `minLength: 1` instead of being quietly renamed here.
      name: request.name ?? defaultSavedPlanName(createdAt),
      createdBy: request.createdBy,
      createdById: request.createdById,
      createdAt,
      input,
      schedule,
    };
    const written = await this.opts.resource.writePlan(record, this.quota, request.scoped);
    // Switched over rather than tested for `null`, so a fourth repository
    // outcome would stop compiling here instead of being read as a save.
    switch (written.outcome) {
      case 'written':
        return { outcome: 'saved', record };
      case 'refused':
        return { outcome: 'refused', refusal: written.refusal };
      case 'snapshot_busy':
        return { outcome: 'snapshot_busy' };
      case 'forbidden':
        return {
          outcome: 'forbidden',
          ...(written.permission === undefined ? {} : { permission: written.permission }),
        };
      case 'not_found':
        return { outcome: 'no_work_package' };
    }
  }

  /**
   * Serialize one detached observation for both saving and current comparison.
   * Connected derivation/cache selection finishes before the live reader returns;
   * historical conversion, serialization and subsequent digest work hold no live snapshot.
   * Header versions and algorithm identity come from the serialized body: current input13
   * with ordinary schedule3 or connected schedule4. Dates use the captured target anchor.
   */
  private async captureSchedulePlan(
    workPackageId: string,
    access?: ResourceAccess,
    timing?: { openedAt?: number },
  ): Promise<SerializedSchedulePlan | null> {
    const attempt = await this.captureAndAttempt(workPackageId, access, timing);
    if (attempt === null) return null;
    return this.serializeCapturedAttempt(attempt);
  }

  /** Serialization uses only completed detached evidence and performs no observation or scheduling. */
  private serializeCapturedAttempt(
    attempt:
      ScheduleAttempt | { readonly kind: 'connected'; readonly history: ConnectedHistoryCapture },
  ): SerializedSchedulePlan {
    if ('kind' in attempt) {
      const { input, schedule } = attempt.history;
      return {
        input,
        inputBytes: JSON.stringify(input),
        schedule: schedule.present
          ? {
              present: true,
              bytes: serializeSavedConnectedScheduleBody(schedule.body),
              version: schedule.body.version,
              algorithmId: schedule.body.algorithmId,
            }
          : schedule,
      };
    }
    // Successful ordinary capture is local evidence: its owner runs captureLocalTypedDependency
    // over every incident edge in the same snapshot and refuses either foreign endpoint.
    // Proof: substituting the original12 writer lost the actual scoped SQLite saved
    // inventory/version contract (current-writer13-fault-local-old-writer-v5).
    const input = canonicalisePlanInputV13(
      planInputRowsOf(attempt.reads),
      attempt.reads.leafSteps,
      { kind: 'local' },
    );
    const built = attempt.schedule.present
      ? representableScheduleBody(
          attempt.schedule.planned,
          attempt.reads.workPackage.startDate,
          attempt.schedule.algorithmId,
        )
      : null;
    return {
      input,
      inputBytes: serialiseCanonicalPlanInput(input),
      schedule:
        // Proof: bypassing this absence branch made the existing calendar-range current test throw on null (slice-d-fault-calendar-range.log, 2026-10-22).
        built === null
          ? {
              present: false,
              absentReason: attempt.schedule.present ? 'infeasible' : attempt.schedule.absentReason,
            }
          : {
              present: true,
              bytes: serialiseScheduleBody(built),
              version: built.version,
              algorithmId: built.algorithmId,
            },
    };
  }

  /**
   * Captures one detached input and asks the shared scheduler for that exact input.
   * Explicit shared capture borrows {@link SharedPeopleReader}'s coherent chain selection;
   * the same detached evidence feeds save and current comparison through the S4 policy below.
   *
   * Under isolated capture, {@link SavedPlanResource.capturePlan} closes its snapshot before it
   * returns, so both Fast scheduling and optimized-cache selection happen with
   * no capture connection held. The scheduler receives `mode: 'capture'`: it
   * may read an already-computed optimized answer, but it cannot mutate live
   * generations, slots or queues to create one for a historical record.
   *
   * The scheduler's closed state is mapped to the stored S4 policy here:
   * selected ready answers are stored with their exact algorithm identity;
   * work still converging is `pending`; failed or corrupt work is
   * `unavailable`; solver infeasibility and dependency cycles are
   * `infeasible`. A missing work package remains distinct as `null`.
   */
  private async captureAndAttempt(
    workPackageId: string,
    access?: ResourceAccess,
    timing?: { openedAt?: number },
  ): Promise<
    | ScheduleAttempt
    | { readonly kind: 'connected'; readonly history: ConnectedHistoryCapture }
    | null
  > {
    const snapshotOpened =
      timing === undefined
        ? undefined
        : () => {
            timing.openedAt = this.opts.now();
          };
    // Proof: ignoring shared capture stored start 2 instead of 3 in the upstream-edit/delete negative.
    let observed:
      Awaited<ReturnType<NonNullable<SavedPlanServiceOptions['captureSharedPlan']>>> | undefined;
    if (this.opts.captureSharedPlan !== undefined) {
      // Proof: removing this guard made the installed feature's no-access save and
      // current test invoke the shared callback twice before any authorization.
      if (access === undefined)
        throw new Error('installed shared saved-plan capture requires admitted human access');
      observed = await this.opts.captureSharedPlan(workPackageId, access, snapshotOpened);
    }
    // Proof: a second callback failed installed cache-replacement equality; forcing live scheduler mode wrote a generation in the mounted no-admission test (2026-10-22).
    if (observed?.kind === 'connected')
      return { kind: 'connected', history: captureConnectedHistory(observed, workPackageId) };
    if (observed?.kind === 'access_refused') throw new SavedPlanCaptureRefusal(observed.refusal);
    const shared = observed?.kind === 'isolated' ? undefined : observed;
    if (shared?.kind === 'not_found') return null;
    // Proof: retaining the mode observation's timestamp let an unstamped isolated capture save.
    if (shared === undefined && timing !== undefined) delete timing.openedAt;
    const reads =
      shared === undefined
        ? await this.opts.resource.capturePlan(workPackageId, snapshotOpened)
        : shared.reads;
    if (reads === null) return null;
    if (shared?.kind === 'engine_unavailable')
      return { reads, schedule: { present: false, absentReason: 'unavailable' } };
    if (shared?.kind === 'unavailable')
      return {
        reads,
        schedule: {
          present: false,
          absentReason: 'infeasible',
        },
      };
    const input = shared?.input ?? scheduleInputOfCaptured(reads);
    try {
      const scheduled =
        shared?.scheduled ??
        this.opts.scheduler.read({
          workPackageId,
          input,
          engine: reads.workPackage.scheduleEngine,
          objective: reads.workPackage.scheduleObjective,
          enabled: reads.workPackage.optimizationEnabled,
          mode: 'capture',
        });
      return this.attemptOfScheduled(reads, scheduled);
    } catch (failure) {
      if (!(failure instanceof ScheduleCycleError)) throw failure;
      return { reads, schedule: { present: false, absentReason: 'infeasible' } };
    }
  }
  /** Preserves the existing saved S4 interpretation for one completed scheduler observation. */
  private attemptOfScheduled(
    reads: ResolvedPlanInputReads,
    scheduled: ScheduleRead,
  ): ScheduleAttempt {
    if (scheduled.kind === 'engine_unavailable')
      return { reads, schedule: { present: false, absentReason: 'unavailable' } };
    if (!reads.workPackage.optimizationEnabled || reads.workPackage.scheduleEngine === 'fast') {
      return {
        reads,
        schedule: {
          present: true,
          planned: scheduled.fast,
          algorithmId: SCHEDULE_ALGORITHM_ID,
        },
      };
    }
    const optimization = scheduled.optimization;
    if (optimization === null) {
      throw new Error('optimized capture returned no optimization state');
    }
    const objective = reads.workPackage.scheduleObjective;
    const variant = optimization.variants[objective];
    switch (variant.state) {
      case 'ready': {
        const planned = optimization.schedules[objective];
        if (planned === null)
          throw new Error(`optimized capture reported ready without ${objective}`);
        return {
          reads,
          schedule: {
            present: true,
            // Proof: substituting `scheduled.fast` here stored
            // `waitingForCapacity: 0`; the selected ready schedule test expected 73.
            // Proof: mounted shared selected-ready save stored start 3 instead of 8.
            planned,
            algorithmId: `optimized:${optimization.contractVersion}:${objective}:${String(optimization.budgetMs)}`,
          },
        };
      }
      case 'idle':
      case 'pending':
      case 'retrying':
        return { reads, schedule: { present: false, absentReason: 'pending' } };
      case 'failed':
      case 'corrupt':
        return { reads, schedule: { present: false, absentReason: 'unavailable' } };
      case 'plan-infeasible':
        return { reads, schedule: { present: false, absentReason: 'infeasible' } };
    }
  }
}

/** Projects the same serialized current representation for raw compatibility and admitted current captures. */
function projectCurrentSide(captured: SerializedSchedulePlan): PlanSide {
  return {
    ...projectSavedPlanInput(captured.input, captured.input.schemaVersion),
    comparison: { kind: 'captured' },
    schedule: captured.schedule.present
      ? {
          present: true,
          algorithmId: captured.schedule.algorithmId,
          // Boundary: serializeCapturedAttempt serialized a validated domain schedule body.
          body: JSON.parse(captured.schedule.bytes) as PlanScheduleValue,
        }
      : captured.schedule,
  };
}

/**
 * A verified read, as a comparison side (task 7.3b).
 *
 * The resource verifies new-format semantics without rewriting stored bytes.
 * This projection decodes every supported input through its versioned historical boundary.
 * Original stored bytes were already verified, and no live foreign facts are consulted.
 */
function planSideOfRead(plan: SavedPlanRead, stepIdentity: StepIdentityRead): PlanSide {
  const projected = projectSavedPlanInput(JSON.parse(plan.input.bytes), plan.input.schemaVersion);
  return projectSavedStepIdentity(
    {
      // Proof: always using the legacy decoder returned 422 for the mounted complete
      // connected self-comparison (use-legacy-comparison-reader.log.txt).
      ...projected,
      comparison: { kind: 'captured' },
      schedule: plan.schedule.present
        ? {
            present: true,
            algorithmId: plan.schedule.algorithmId,
            body: readScheduleProjection(plan.schedule.body),
          }
        : { present: false, absentReason: plan.schedule.absentReason },
    },
    stepIdentity,
  );
}

/** Original bytes were verified before this detached projection; no live plan or scheduler is consulted. */
function readScheduleProjection(body: SavedPlanReadBody): PlanScheduleValue {
  const raw: unknown = JSON.parse(body.bytes);
  const projected =
    body.schemaVersion === 2 || body.schemaVersion === 4
      ? readSavedConnectedScheduleBody(raw)
      : readSavedPlainScheduleBody(raw, body.schemaVersion);
  // Boundary: both versioned readers validate every unknown extension recursively as finite plain JSON via detachHistory.
  return projected as unknown as PlanScheduleValue;
}
