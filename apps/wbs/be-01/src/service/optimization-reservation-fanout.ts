import type { CommittedWorkPackageEvent } from '@wbs/core/ports/committed-fanout';
import type { EventLogStore } from '@wbs/core/ports/event-log-store';
import type { CapturedFanout, FanoutCaptureStore } from '@wbs/core/ports/fanout-capture-store';
import { recordCommittedFanout } from '@wbs/core/service/committed-fanout';
import { solverSlot } from '@wbs/store-sqlite/schema';
import type { SqliteSource } from '@wbs/store-sqlite/source';

type ReservationCapture = FanoutCaptureStore &
  Required<Pick<FanoutCaptureStore, 'resolveLifecycleOwner'>>;

export function requireReservationCapture(
  capture: FanoutCaptureStore | undefined,
  reservation: 'initial' | 'dequeue' | 'Retry',
): asserts capture is ReservationCapture {
  if (capture?.resolveLifecycleOwner === undefined)
    throw new Error(`${reservation} reservation lacks borrowed ownership and capture`);
}

/** Runs inside the caller's writer turn so reclaim and its event rows settle together. */
export async function recordReservationFanout<T>(
  db: SqliteSource['db'],
  eventLog: EventLogStore,
  capture: ReservationCapture,
  now: () => number,
  mutate: (onFinished: (target: { readonly workPackageId: string }) => void) => T,
): Promise<{ decision: T; envelopes: readonly CommittedWorkPackageEvent[] }> {
  const ownership = new Map<string, string>();
  for (const { workPackageId } of db
    .select({ workPackageId: solverSlot.workPackageId })
    .from(solverSlot)
    .all()) {
    if (ownership.has(workPackageId)) continue;
    const owner = await capture.resolveLifecycleOwner(workPackageId);
    if (owner.kind === 'scoped') ownership.set(workPackageId, owner.organizationId);
  }

  // Reclaim can finish work packages in multiple organizations during one reservation.
  const before = new Map<string, CapturedFanout>();
  for (const organizationId of new Set(ownership.values()))
    before.set(organizationId, await capture.capture(organizationId));

  const finished = new Set<string>();
  const decision = mutate(({ workPackageId }) => finished.add(workPackageId));
  const envelopes: CommittedWorkPackageEvent[] = [];
  for (const [organizationId, oldObservation] of before) {
    // A selected contract can retire while its work package's local scheduling facts stay equal.
    const causes = [...finished].filter(
      (workPackageId) => ownership.get(workPackageId) === organizationId,
    );
    const after = await capture.capture(organizationId);
    envelopes.push(...(await recordCommittedFanout(eventLog, oldObservation, after, now, causes)));
  }
  return { decision, envelopes };
}
