import type { CommittedFanoutDelivery } from '@wbs/core/ports/committed-fanout';
import type { UnitOfWork } from '@wbs/core/ports/unit-of-work';
import { solverAdmissionStartedAt } from '@wbs/store-sqlite/optimization-admission';
import { dequeueSolverRequest } from '@wbs/store-sqlite/optimization-queue';
import type { SqliteSource } from '@wbs/store-sqlite/source';

import type { OptimizationRepository } from '../module/optimization/contract';
import {
  recordReservationFanout,
  requireReservationCapture,
} from './optimization-reservation-fanout';

/** Owns the entire FIFO dequeue loop, global reclaim and victim events in one source turn. */
export function createDequeueReservationOwner(
  db: SqliteSource['db'],
  uow: UnitOfWork,
  delivery: CommittedFanoutDelivery,
): OptimizationRepository['dequeueRequest'] {
  return (request) =>
    uow.run(async (scope) => {
      const capture = scope.fanoutCapture;
      requireReservationCapture(capture, 'dequeue');
      const value = await recordReservationFanout(
        db,
        scope.stores.eventLog,
        capture,
        () => delivery.now(),
        (onFinished) => {
          const dequeued = dequeueSolverRequest(db, request, onFinished);
          if (dequeued.kind !== 'reserved') return dequeued;
          return {
            ...dequeued,
            admission: {
              ...dequeued.admission,
              startedAt: solverAdmissionStartedAt(dequeued.admission, dequeued.entry.budgetMs),
            },
          };
        },
      );
      // Proof: discarding envelopes on empty/capacity-full kept B's durable
      // A-cause row but lost its gateway push in both mounted cases.
      return { commit: true, value };
    });
}
